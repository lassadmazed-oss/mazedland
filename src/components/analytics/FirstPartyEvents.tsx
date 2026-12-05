"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useSetting } from "@/components/settings/SettingsProvider";
import { isConsolePath } from "@/lib/analytics/ga";
import { configureFirstParty, isUuid, resetImpressions, trackEvent, type EventName } from "@/lib/analytics/events";
import { EVENT_NAMES } from "@/lib/analytics/events";
import { landingFrom, type LandingParams } from "@/lib/analytics/source";
import { useAnalytics } from "./GoogleAnalytics";

const KNOWN = new Set<string>(EVENT_NAMES);

/** The site's own hosts: a page reached from one of them is not a new visit. */
const OWN_HOSTS = ["mazed.immo", "mazedland.vercel.app"];

/**
 * Where this visit came from, read once per page load (the referrer and the
 * link's words do not change while the visitor moves inside the site), and
 * the path it belongs to: the page view of that path carries it until the
 * visitor moves to another page — React running the effect twice sends the
 * same event twice, which the queue counts once.
 */
let landing: { path: string; params: LandingParams | null; spent: boolean } | null = null;
function landingFor(pathname: string, capture: boolean): LandingParams | null {
  if (!capture) return null;
  if (!landing) {
    const own = [...OWN_HOSTS, window.location.hostname];
    landing = { path: pathname, params: landingFrom(window.location.href, document.referrer, own), spent: false };
  }
  if (landing.spent) return null;
  if (landing.path !== pathname) {
    landing.spent = true;
    return null;
  }
  return landing.params;
}

/**
 * The site's own count, wired (src/lib/analytics/events.ts): tells the queue
 * what the settings and the visitor say, counts a page view on every
 * navigation — the first one with where the visitor came from
 * (src/lib/analytics/source.ts) — and listens for taps on anything that
 * carries `data-track` (a server-rendered link can be counted without
 * becoming a client component: `data-track="agence_contact"
 * data-track-via="call" data-track-shop="<id>"`). Renders nothing; never on
 * the console, never from a team device (analytics_exclude_team).
 */
export function FirstPartyEvents() {
  const pathname = usePathname();
  const enabled = useSetting("analytics_events_enabled");
  const waitForConsent = useSetting("analytics_events_consent");
  const countRefusals = useSetting("analytics_count_refusals");
  const captureSources = useSetting("analytics_capture_sources");
  const { askConsent, consent, team } = useAnalytics();

  useEffect(() => {
    configureFirstParty({ enabled, waitForConsent, askConsent, consent, countRefusals, team });
  }, [enabled, waitForConsent, askConsent, consent, countRefusals, team]);

  useEffect(() => {
    if (!enabled || isConsolePath(pathname)) return;
    // A new page: what it shows is shown anew, even an annonce seen a page ago.
    resetImpressions();
    trackEvent("page_view", landingFor(pathname, captureSources) ?? {}, {}, { ga: false });
  }, [pathname, enabled, captureSources]);

  useEffect(() => {
    if (!enabled) return;
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest<HTMLElement>("[data-track]");
      if (!el) return;
      const name = el.dataset.track ?? "";
      if (!KNOWN.has(name)) return;
      const params: Record<string, string> = {};
      for (const [k, v] of Object.entries(el.dataset)) {
        if (k.startsWith("track") && k.length > 5 && k !== "trackListing" && k !== "trackShop" && v) {
          params[k.slice(5).toLowerCase()] = v;
        }
      }
      trackEvent(name as EventName, params, {
        listing: isUuid(el.dataset.trackListing) ? el.dataset.trackListing : undefined,
        shop: isUuid(el.dataset.trackShop) ? el.dataset.trackShop : undefined,
      });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [enabled]);

  return null;
}
