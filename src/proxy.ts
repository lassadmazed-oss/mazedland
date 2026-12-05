import createIntlMiddleware from "next-intl/middleware";
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "./i18n/routing";
import { log } from "./lib/log";
import { isSupabaseAuthCookie } from "./lib/supabase/session-cookie";
import { logActivity } from "./lib/activity";
import { trustedIp } from "./lib/clientIp";
import { annoncePath, doorVerdict, isBlockedCrawler, isSearchCrawler, limitedCrawler } from "./lib/crawlers";
import { annonceExists } from "./lib/annonceExists.server";
import { crawlerBudget, crawlerOverBudget } from "./lib/crawlerBudget.server";
import { pageViewRate } from "./lib/pageViewSample";
import { publicPathOfTwin, queryViewPath } from "./lib/queryViews";
import { aliasRedirect } from "./lib/hostRedirect";
import { TEAM_COOKIE, teamCookieOptions } from "./lib/analytics/team";

const intlMiddleware = createIntlMiddleware(routing);

// Legacy locale prefixes we used to support. Now redirected to /fr to
// preserve bookmarks, share links, and any indexed URLs. (/ar is served again.)
const LEGACY_LOCALES = ["en"] as const;

/**
 * Two-stage middleware:
 *
 *   1. next-intl handles locale routing (prefix enforcement, locale
 *      cookie, etc.) and produces the base response. It may rewrite or
 *      redirect — we capture that response so we can attach Supabase
 *      cookie updates on top.
 *
 *   2. We open a server-side Supabase client bound to the incoming
 *      request and merging cookie updates into the next-intl response.
 *      Calling `supabase.auth.getUser()` refreshes the auth token if it
 *      is close to expiry; without this, the session can silently lapse
 *      and the user sees the signed-out shell after the next reload —
 *      the symptom we saw after login.
 *
 * Supabase env not configured? Return the next-intl response unchanged
 * (dev clones without `.env.local` keep working).
 *
 * Named `proxy`, not `middleware`: Next 16 renamed the file convention and
 * warns on the old name at every build. Same runtime, same matcher.
 */
const mwLog = log.scope("mw");

// Pageview activity_log sampling — the single highest-volume write in the system
// (one INSERT per non-prefetch navigation). Tunable via env so an operator can
// dial it down under heavy load WITHOUT a redeploy. Defaults preserve prior
// behavior: log EVERY authenticated view (the bounded "who's active" signal) and
// 10% of anonymous views. Set ACTIVITY_PAGEVIEW_AUTH_SAMPLE=0.25 to keep ~a
// quarter of authenticated views at thousands-of-users scale, etc.
const clamp01 = (v: unknown, fb: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : fb;
};
const PAGEVIEW_AUTH_SAMPLE = clamp01(process.env.ACTIVITY_PAGEVIEW_AUTH_SAMPLE, 1);
const PAGEVIEW_ANON_SAMPLE = clamp01(process.env.ACTIVITY_PAGEVIEW_ANON_SAMPLE, 0.1);
// The team moving about the console: one view in ten (src/lib/pageViewSample.ts).
const PAGEVIEW_CONSOLE_SAMPLE = clamp01(process.env.ACTIVITY_PAGEVIEW_CONSOLE_SAMPLE, 0.1);

export async function proxy(req: NextRequest) {
  const t0 = performance.now();
  const { pathname, search } = req.nextUrl;

  // A page asked on the hosting alias moves to the real domain (src/lib/hostRedirect.ts).
  const moved = aliasRedirect(req.headers.get("host"), pathname, search);
  if (moved) return NextResponse.redirect(moved, 308);

  // A crawler that costs a render per visit and sends nobody (src/lib/crawlers.ts):
  // refused first, before any routing, session or log. /robots.txt and the sitemap
  // are outside this proxy's matcher, so it can still read what it is asked not to fetch.
  if (isBlockedCrawler(req.headers.get("user-agent"))) {
    return new NextResponse("Crawling is not allowed here: see /robots.txt", {
      status: 403,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" },
    });
  }

  // A crawler let in through the small door (src/lib/crawlers.ts): no query string, so many pages a day.
  const limited = limitedCrawler(req.headers.get("user-agent"));
  if (limited) {
    const budget = await crawlerBudget(limited);
    const hasQuery = search.length > 1;
    const verdict = doorVerdict({ hasQuery, budget, over: budget > 0 && !hasQuery ? await crawlerOverBudget(limited, budget) : null });
    if (verdict !== "allow") {
      return new NextResponse(
        verdict === "over" ? "Daily crawl budget reached: come back tomorrow." : "Only pages without a query string, see /robots.txt",
        {
          status: verdict === "over" ? 429 : 403,
          headers: {
            "content-type": "text/plain; charset=utf-8",
            ...(verdict === "over" ? { "retry-after": "21600" } : { "cache-control": "public, max-age=3600" }),
          },
        },
      );
    }
  }

  // A missing annonce is a real 404 for the search engines (2026-11-25). The [locale]
  // loading boundary streams every page with a 200 before the page's notFound() can
  // change it — a « soft 404 » they keep crawling and report. An unmatched route is a
  // true 404, so the address is rewritten to one. Checked for their crawlers only (one
  // small REST call); a person still gets « Annonce introuvable ». A malformed id is a
  // 404 for everyone, without asking the database.
  const annonce = annoncePath(pathname);
  if (annonce && (!annonce.wellFormed || (isSearchCrawler(req.headers.get("user-agent")) && (await annonceExists(annonce.id)) === false))) {
    return NextResponse.rewrite(new URL(`/${annonce.locale}/__introuvable`, req.url));
  }

  // Legacy /en/* → /fr/* (preserve querystring + hash).
  for (const legacy of LEGACY_LOCALES) {
    if (pathname === `/${legacy}` || pathname.startsWith(`/${legacy}/`)) {
      const rest = pathname.slice(legacy.length + 1) || "/";
      const target = new URL(`/fr${rest === "/" ? "" : rest}${search}`, req.url);
      mwLog.info(`redirect ${pathname} → ${target.pathname}`);
      return NextResponse.redirect(target, 308);
    }
  }

  // The gates below match the decoded path: /fr/%61dmin routes to /fr/admin.
  let decodedPath = pathname;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    // A malformed escape routes nowhere; the raw path is matched as is.
  }

  // A page's dynamic twin is an internal address (src/lib/queryViews.ts):
  // asked for directly, it is the public one that answers.
  const publicPath = publicPathOfTwin(decodedPath);
  if (publicPath !== null) {
    return NextResponse.redirect(new URL(`${publicPath}${search}`, req.url), 307);
  }

  const res = intlMiddleware(req);

  // An address whose query picks another view of a static page (?page=2,
  // ?tag=…, ?deal=…) is drawn by the page's twin, which reads the query; the
  // bare address stays on the CDN. Only where next-intl lets the request
  // through as it is — never over one of its redirects.
  if (res.headers.get("x-middleware-next") === "1") {
    const twin = queryViewPath(pathname, req.nextUrl.searchParams);
    if (twin) {
      res.headers.delete("x-middleware-next");
      res.headers.set("x-middleware-rewrite", new URL(`${twin}${search}`, req.url).toString());
    }
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    mwLog.debug(`${req.method} ${pathname}`, { ms: Math.round(performance.now() - t0), supa: "no-env" });
    return res;
  }

  // Prefetch requests (Next router prefetch on hover/viewport) only warm the
  // client cache — they should NOT trigger the auth-token refresh, the gate
  // redirects (a prefetch never follows them), or activity logging. The real
  // navigation re-runs this middleware in full. Skipping here both speeds up
  // prefetch and avoids many background prefetches racing on token refresh.
  const isPrefetch =
    req.headers.get("next-router-prefetch") === "1" ||
    req.headers.get("purpose") === "prefetch" ||
    req.headers.get("x-purpose") === "prefetch";
  // The console is never skipped: a prefetch header is a header anyone can send.
  // Matched on the decoded path, since /fr/%61dmin routes to /fr/admin too.
  const adminMatch = decodedPath.match(/^\/+(fr|ar|en)\/+admin(?:\/.*)?$/i);
  if (isPrefetch && !adminMatch) {
    mwLog.debug(`prefetch ${pathname} · auth skipped`, {
      ms: Math.round(performance.now() - t0),
    });
    return res;
  }

  // Anonymous visitors have no Supabase auth cookie, so there is no token
  // to refresh — calling getUser() for them is a pure-waste NETWORK round
  // trip to the Auth server on EVERY page view (and it defeats the CDN on
  // otherwise-static pages). At tens of thousands of visitors this is the
  // single most-hit server cost, so we skip the whole Supabase client +
  // getUser() round-trip unless an auth-token cookie is actually present.
  // The gates below stay correct on the null-user path: the account-gate
  // still redirects anonymous users to login; the auth-page gate simply
  // no-ops (it only acts when authUserId is set).
  //
  // Supabase SSR stores the session in cookie(s) named
  // `sb-<project-ref>-auth-token` (sometimes chunked `.0`, `.1`), so a
  // name containing `-auth-token` reliably detects a logged-in session.
  const hasAuthCookie = req.cookies
    .getAll()
    .some((c) => isSupabaseAuthCookie(c.name));

  let authUserId: string | null = null;
  let authUserEmail: string | null = null;
  let isAdmin = false;
  let needsCode = false;

  if (hasAuthCookie) {
    const supabase = createServerClient(url, key, {
      cookies: {
        getAll() {
          return req.cookies.getAll();
        },
        setAll(toSet) {
          for (const { name, value, options } of toSet) {
            req.cookies.set(name, value);
            res.cookies.set(name, value, options);
          }
        },
      },
    });

    const endAuth = mwLog.time(`auth.getClaims ${pathname}`);
    try {
      // Refresh the token if needed, and read who it is. getClaims() checks the
      // token's signature HERE, against the project's public key (ES256, its
      // JWKS fetched once and kept), where getUser() asked the Auth server on
      // every page and every move between pages of a signed-in visitor
      // (2026-11-25, the speed plan). An expired token is still refreshed
      // (setAll above). The pages that act for the user check again.
      const { data } = await supabase.auth.getClaims();
      authUserId = (data?.claims?.sub as string | undefined) ?? null;
      authUserEmail = (data?.claims?.email as string | undefined) ?? null;
      if (adminMatch && authUserId) {
        const { data: profile } = await supabase.from("profiles").select("role").eq("id", authUserId).maybeSingle();
        isAdmin = profile?.role === "admin";
        // An admin who set up the authenticator app types its code first (src/lib/admin/mfa.ts).
        // Read from the session itself; the layout and every page check again with the Auth server.
        if (isAdmin) {
          const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
          needsCode = aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2";
        }
      }
    } catch (err) {
      mwLog.warn(`session refresh failed: ${err instanceof Error ? err.message : err}`);
    } finally {
      endAuth();
    }
  }

  // Auth-page gate. A signed-in user has no reason to see the sign-in /
  // sign-up surfaces — bounce them to the home shell. `reset-password`
  // is deliberately excluded: Supabase's recovery link establishes a
  // temporary session, so the user IS "logged in" while legitimately
  // setting a new password there, and gating it would break recovery.
  // On the decoded path, like the console gate: /fr/%6cogin is /fr/login.
  const authPageMatch = decodedPath.match(
    /^\/(fr|ar|en)\/(login|signup|forgot-password)\/?$/i,
  );
  if (authPageMatch && authUserId) {
    const target = new URL(`/${authPageMatch[1]}`, req.url);
    mwLog.info(`auth-gate ${pathname} → ${target.pathname}`);
    return NextResponse.redirect(target, 307);
  }

  // Private-area gate. Every /account page needs a session — an anonymous
  // visitor (e.g. tapping the account icon while signed out) is sent
  // straight to login with a `next` param so they return here afterwards.
  // The watchlist, the demande form and the publish form need one too; their
  // own redirect() ran after the response had started (a 200 with a meta
  // refresh), so they are gated here as well. On the decoded path: the raw
  // one let /fr/%61ccount through.
  // The demande form is open to visitors since 2026-11-13: they confirm their
  // number at the end (/api/requests/guest), and the page itself sends to
  // login when that cannot be (setting off, no SMS). Editing one (?id=) is
  // still an account's.
  const accountMatch =
    decodedPath.match(/^\/(fr|ar|en)\/(?:account(?:\/.*)?|watchlist|annonces\/nouvelle(?:\/.*)?)\/?$/i) ??
    (req.nextUrl.searchParams.has("id") ? decodedPath.match(/^\/(fr|ar|en)\/demandes\/nouvelle\/?$/i) : null);
  if (accountMatch && !authUserId) {
    const next = `${pathname}${search}`;
    const target = new URL(
      `/${accountMatch[1]}/login?next=${encodeURIComponent(next)}`,
      req.url,
    );
    mwLog.info(`account-gate ${pathname} → ${target.pathname}`);
    return NextResponse.redirect(target, 307);
  }

  // Console gate. The admin layout redirects a non-admin too, but Next renders
  // a layout and its page in parallel, so the page's data was already in the
  // response when that redirect arrived: an anonymous request for
  // /admin/vendeurs carried sellers' phone numbers. Here nothing has rendered
  // yet. Fails closed — an error above leaves isAdmin false.
  if (adminMatch && !isAdmin) {
    const target = authUserId
      ? new URL(`/${adminMatch[1].toLowerCase()}`, req.url)
      : new URL(`/${adminMatch[1].toLowerCase()}/login?next=${encodeURIComponent(`${pathname}${search}`)}`, req.url);
    mwLog.info(`admin-gate ${pathname} → ${target.pathname}`);
    return NextResponse.redirect(target, 307);
  }
  if (adminMatch && needsCode) {
    const target = new URL(`/${adminMatch[1].toLowerCase()}/mfa?next=${encodeURIComponent(`${pathname}${search}`)}`, req.url);
    mwLog.info(`admin-mfa ${pathname} → ${target.pathname}`);
    const out = NextResponse.redirect(target, 307);
    // A refreshed token set above must reach the browser with the redirect.
    for (const c of res.cookies.getAll()) out.cookies.set(c);
    return out;
  }
  // An admin in the console: this browser is the team's, left out of the
  // statistics from now on, signed in or not (src/lib/analytics/team.ts).
  // Set when missing (the first console page, or the first after it expired).
  if (adminMatch && isAdmin && req.cookies.get(TEAM_COOKIE)?.value !== "1") {
    res.cookies.set(TEAM_COOKIE, "1", teamCookieOptions(req.nextUrl.protocol === "https:"));
  }

  // The KYC entry-page gate that stood here is gone with KYC. next.config
  // redirects every /kyc path to /account before this function runs, so the
  // gate could never fire — it was a profiles query waiting for a route that
  // no longer answers.

  // Activity log — record the page view (who is on the site, what page).
  // Fire-and-forget so navigation is never slowed. We log real page
  // navigations only: GET requests that aren't router prefetches.
  //
  // SCALE: a DB write on EVERY pageview is the highest-volume write in the
  // system and erodes the CDN/ISR savings. Keep every AUTHENTICATED view (the
  // valuable "who is active, where" audit signal, bounded by logged-in users)
  // but SAMPLE anonymous views — those are the unbounded bulk and Vercel
  // Analytics already covers anonymous traffic. Cuts the write amplification
  // by ~an order of magnitude at scale.
  const pvSample = pageViewRate(decodedPath, authUserId !== null, {
    signedIn: PAGEVIEW_AUTH_SAMPLE,
    anonymous: PAGEVIEW_ANON_SAMPLE,
    console: PAGEVIEW_CONSOLE_SAMPLE,
  });
  if (req.method === "GET" && Math.random() < pvSample) {
    logActivity({
      type: "page_view",
      userId: authUserId,
      userEmail: authUserEmail,
      path: pathname,
      method: req.method,
      ip: trustedIp(req),
      userAgent: req.headers.get("user-agent") ?? null,
      referer: req.headers.get("referer") ?? null,
    });
  }

  mwLog.debug(`${req.method} ${pathname}`, { ms: Math.round(performance.now() - t0) });
  return res;
}

export const config = {
  // Skip Next internals, API routes and static files — told by their
  // extension, not by « any dot in the path »: that skipped
  // /fr/admin/popups/a.b/edit too, so the gates above never ran for a dotted
  // segment and an anonymous request got the page shell with the layout's
  // late redirect inside it (the QA tour, 2026-10-30). Everything else routes
  // through the i18n + auth refresh pipeline. src/proxy.test.ts reads this
  // literal: a page must never match the extension list.
  matcher: ["/((?!api|_next|_vercel|.*\\.(?:ico|png|jpe?g|gif|webp|avif|svg|css|js|mjs|map|json|txt|xml|webmanifest|woff2?|ttf|otf|bin|wasm|mp4|webm|pdf|zip|csv)$).*)"],
};
