import { CompareBar } from "@/components/compare/CompareBar";
import { Optional } from "@/components/ui/Optional";
import { NextIntlClientProvider } from "next-intl";
import { clientMessages } from "@/lib/i18n/publicMessages";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { Suspense } from "react";
import { VercelMeasure } from "@/components/analytics/VercelMeasure";
import { routing } from "@/i18n/routing";
import { isRtl } from "@/lib/i18n";
import { jakarta, cairo } from "../fonts";
import { MobileShell } from "@/components/layout/MobileShell";
import { CardIconSprite } from "@/components/icons/CardIcons";
import { DOM_GUARD_SCRIPT } from "@/lib/domGuard";
import { APP_NO_ZOOM_SCRIPT } from "@/lib/appZoom";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { NetworkStatus } from "@/components/layout/NetworkStatus";
import { PWARegister } from "@/components/layout/PWARegister";
import { ToastProvider } from "@/components/ui/Toast";
import { PopupManagerLazy } from "@/components/popups/PopupManagerLazy";
import { FavoritesSync } from "@/components/listing/FavoritesSync";
import { ClientLogger } from "@/components/dev/ClientLogger";
import { ClientErrorReporter } from "@/components/observability/ClientErrorReporter";
import type { Metadata } from "next";
import { SettingsProvider } from "@/components/settings/SettingsProvider";
import { GoogleAnalytics } from "@/components/analytics/GoogleAnalytics";
import { FirstPartyEvents } from "@/components/analytics/FirstPartyEvents";
import { NoNegativeNumbers } from "@/components/ui/NoNegativeNumbers";
import { LocalizedValidation } from "@/components/ui/LocalizedValidation";
import { clientSettings, getSettings } from "@/lib/settings/server";
import { guidesListed } from "@/lib/guides/server";

// The settings an admin changes reach every page (feature switches, limits):
// saving them rebuilds the pages from the next visit on (revalidateSite,
// src/lib/revalidatePublic.ts). The number below is only a CEILING. Next keeps
// the LOWEST `revalidate` of a route's layouts and page, so a low one here
// capped every page under it to a rebuild a minute, however slow its content;
// and a page whose bytes come out different at each rebuild is stored again
// each time (ISR writes, billed per 8 KB: the market figures, the Pro page and
// the directory cost about $6 in eleven days, 2026-11-14). A page sets its own.
export const revalidate = 3600;

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

const OG_LOCALE: Record<string, string> = { fr: "fr_TN", ar: "ar_TN" };

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "brand" });
  const title = `${t("name")} — ${t("titleSuffix")}`;
  // Search Console and Bing Webmaster Tools: the owner's codes, set in Réglages → Statistiques.
  const settings = await getSettings();
  const verification = {
    ...(settings.seo_google_verification ? { google: settings.seo_google_verification } : {}),
    ...(settings.seo_bing_verification ? { other: { "msvalidate.01": settings.seo_bing_verification } } : {}),
  };
  // `title.absolute`, not `title.default`.
  //
  // A child segment's `default` still has the PARENT's `template` applied to
  // it, and the root layout's template is "%s · Mazed Immo" — so the home tab
  // read "Mazed Immo — Petites annonces immobilières en Tunisie · Mazed Immo",
  // with the brand said twice. `absolute` is the documented escape hatch and
  // is what a segment's own landing title wants. Inner pages are unaffected:
  // they set a plain string title and keep inheriting the root's template.
  //
  // These used to be built out of `brand.domain`, the pre-rebrand domain. There
  // is no Mazed Immo domain registered yet, so the strings are built from the
  // name and a title suffix instead of inventing one.
  return {
    title: { absolute: title },
    description: t("tagline"),
    ...(Object.keys(verification).length > 0 ? { verification } : {}),
    openGraph: {
      title,
      description: t("tagline"),
      type: "website",
      siteName: t("name"),
      locale: OG_LOCALE[locale],
      alternateLocale: routing.locales.filter((l) => l !== locale).map((l) => OG_LOCALE[l]),
      images: [{ url: "/og.png", width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description: t("tagline"),
      images: ["/og.png"],
    },
    // No `alternates` here: every page names its own twin and canonical
    // (src/lib/seo.ts). Set here, they reached every page that set none, and
    // /fr/annonces told Google its Arabic version was /ar, the home page.
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  // Enable static rendering for pages under this layout that opt in (e.g. the
  // home page's `revalidate`). Without this, next-intl reads request headers
  // and forces every route dynamic. Must run before getMessages/getTranslations.
  setRequestLocale(locale);
  // What a browser can ask for on any page — not the console's texts, not the
  // server's, not a route's own (its layout adds them): src/lib/i18n/publicMessages.ts.
  const messages = clientMessages(await getMessages());
  const t = await getTranslations("shell");
  const settings = clientSettings(await getSettings());
  // « Guides » in the desktop nav, once there is one to read (the footer's
  // own link asks the same; one query per request, shared).
  const guides = await guidesListed();

  // Origin of the Supabase project so the browser can warm a TLS +
  // HTTP/2 connection before we issue the first auth/db/storage call.
  // Skipped when unset (dev with `.env.example` only).
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseOrigin = supabaseUrl
    ? (() => { try { return new URL(supabaseUrl).origin; } catch { return null; } })()
    : null;

  return (
    <html
      lang={locale}
      dir={isRtl(locale) ? "rtl" : "ltr"}
      // Tells Next.js this `scroll-behavior: smooth` is intentional and
      // shouldn't be disabled during route transitions.
      data-scroll-behavior="smooth"
      className={`${jakarta.variable} ${cairo.variable} h-full antialiased`}
      // Inline bg paints with the first HTML byte, before globals.css
      // resolves — keeps the initial paint on-brand.
      style={{ background: "#ffffff" }}
    >
      <head>
        {/* First, before React starts: a page rewritten by the browser's translation
            (or an extension) no longer breaks into the error page (src/lib/domGuard.ts). */}
        <script dangerouslySetInnerHTML={{ __html: DOM_GUARD_SCRIPT }} />
        {/* The installed app does not zoom under the fingers; a browser tab still does (src/lib/appZoom.ts). */}
        {settings.app_no_zoom && <script dangerouslySetInnerHTML={{ __html: APP_NO_ZOOM_SCRIPT }} />}
        {/*
          Warm TCP + TLS + HTTP/2 connections to origins we hit early
          on every page so the first auth/db/storage call saves the
          ~100–250 ms cold-handshake. preconnect is the strong form
          (full handshake); dns-prefetch is the cheap fallback for
          browsers that ignore preconnect (mostly older WebKit).
        */}
        {supabaseOrigin && (
          <>
            <link rel="preconnect" href={supabaseOrigin} crossOrigin="anonymous" />
            <link rel="dns-prefetch" href={supabaseOrigin} />
          </>
        )}
      </head>
      <body
        className="min-h-full bg-background text-foreground font-sans"
        style={{ background: "#ffffff" }}
      >
        {/* Skip link — first focusable element; lets keyboard/screen-reader
            users jump past the nav straight to the page content. */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-[200] focus:rounded-lg focus:bg-[var(--gold)] focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-white focus:shadow-lg"
        >
          {t("skipToContent")}
        </a>
        {/* The annonce cards' icons, drawn once for the whole page. */}
        <CardIconSprite />
        <NextIntlClientProvider locale={locale} messages={messages}>
          <SettingsProvider value={settings}>
          {/* Google Analytics 4 (Réglages → Statistiques): nothing on the
              console, nothing without an ID or, when asked, consent. Before
              the page, so it is ready when the page's first event fires. */}
          <GoogleAnalytics />
          {/* The site's own count (0204): exact, per annonce, beside Google's. */}
          <FirstPartyEvents />
          <ToastProvider>
            <NetworkStatus />
            <FavoritesSync />
            <MobileShell footer={<SiteFooter />} guides={guides}>{children}</MobileShell>
            {/* Site-wide admin-managed popup surface. Lazy-loaded (ssr:false)
                so its JS + /api/popups/match fetch stay off the critical path.
                Self-skips admin routes so previews don't compete with live
                broadcasts. See PopupManager.tsx for the lifecycle. */}
            <PopupManagerLazy />
            {/* The comparison tray (P3): shows once an annonce is picked. */}
            <Optional name="compare">
              <CompareBar />
            </Optional>
            {/* Inside the provider: it says the browser's checks in the page's language. */}
            <LocalizedValidation />
          </ToastProvider>
          </SettingsProvider>
        </NextIntlClientProvider>
        <PWARegister />
        <NoNegativeNumbers />
        {/* Ships uncaught client errors + unhandled rejections to the server
            log sink — pairs with instrumentation.ts (server errors) for a
            single, unified observability stream. */}
        <ClientErrorReporter />
        {/* Vercel web analytics + Core Web Vitals (zero-config, no DSN).
            Real-user performance + traffic without a third-party tag.
            Only on Vercel: both load their script from /_vercel/*, which
            exists nowhere else — under `next start` they 404 and log two
            console errors on every page. */}
        {process.env.VERCEL ? (
          <>
            <VercelMeasure />
          </>
        ) : null}
        <Suspense fallback={null}>
          <ClientLogger />
        </Suspense>
      </body>
    </html>
  );
}
