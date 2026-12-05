import { PRODUCTION_ORIGIN } from "./siteUrl";

/**
 * The project's own vercel.app alias. It served the whole site with robots
 * « Allow » (audit 2026-12-05): a second copy of every page for the search
 * engines, and links shared from it. Its pages now move to the real domain.
 *
 * Only this exact host: a deployment's own address (mazedland-<hash>-….vercel.app)
 * stays reachable for the checks after a deploy.
 *
 * Pages only. /api is outside the proxy's matcher, and three database cron jobs
 * (notify_sms_http, notify_email_http, social_publish_http) still call
 * mazedland.vercel.app/api/cron/…: a redirect there would stop them.
 */
export const ALIAS_HOSTS: readonly string[] = ["mazedland.vercel.app"];

/** The address on the real domain for a page asked on the alias; null anywhere else. */
export function aliasRedirect(host: string | null | undefined, pathname: string, search: string): string | null {
  const h = (host ?? "").trim().toLowerCase().replace(/:\d+$/, "");
  if (!ALIAS_HOSTS.includes(h)) return null;
  if (pathname === "/api" || pathname.startsWith("/api/")) return null;
  return `${PRODUCTION_ORIGIN}${pathname.startsWith("/") ? pathname : `/${pathname}`}${search}`;
}
