/**
 * The team's devices, left out of the statistics (2026-12-05).
 *
 * The proxy marks a browser the first time an admin opens the console in it
 * (`mz_team`, a year, readable by the page): from then on that browser is not
 * counted, signed in or not — the prospection team reads annonces all day on
 * the same phones. Signed-in admins are left out by their account too
 * (/api/events). Nothing secret: the mark only tells the counter « skip me »,
 * and a visitor who set it by hand would only hide himself.
 * Read by the proxy (edge), /api/events and the browser: no imports.
 */
export const TEAM_COOKIE = "mz_team";

/** How long the mark lasts; renewed whenever the console is opened. Browsers cap a cookie at 400 days. */
export const TEAM_COOKIE_DAYS = 365;

/** Whether a Cookie header (or document.cookie) carries the mark. Pure. */
export function hasTeamMark(cookieHeader: string | null | undefined): boolean {
  if (!cookieHeader) return false;
  return cookieHeader.split(";").some((part) => {
    const [name, value] = part.split("=");
    return name?.trim() === TEAM_COOKIE && value?.trim() === "1";
  });
}

/** The cookie's options as the proxy sets it. */
export function teamCookieOptions(secure: boolean) {
  return { path: "/", maxAge: TEAM_COOKIE_DAYS * 86_400, sameSite: "lax" as const, secure, httpOnly: false };
}
