/**
 * The console's second step (owner's plan, 2026-12-05): a code from an
 * authenticator app (TOTP, Supabase Auth MFA) after the password.
 *
 * - An admin who set up the app must type its code: the session has to be at
 *   level aal2 before the console opens (proxy, layout, every page, every
 *   /api/admin route).
 * - With `admin_mfa_required` on (Réglages), an admin who has not set it up
 *   is sent to set it up first.
 * - Off by default: turning it on for everybody is the owner's decision, once
 *   the team has the app on their phones.
 *
 * The page is /mfa (src/app/[locale]/mfa). A lost phone: a full admin clears
 * the member's factors from « Équipe » (api/admin/equipe/mfa).
 */
export type MfaVerdict = "ok" | "challenge" | "enroll";

type FactorLike = { factor_type?: string | null; status?: string | null };

/** A verified authenticator-app factor on the account. */
export function hasVerifiedTotp(user: { factors?: FactorLike[] | null } | null | undefined): boolean {
  return Boolean(user?.factors?.some((f) => f.status === "verified" && (f.factor_type ?? "totp") === "totp"));
}

/** What an admin must still do before the console opens. */
export function mfaVerdict(input: { currentLevel: string | null | undefined; hasFactor: boolean; required: boolean }): MfaVerdict {
  if (input.hasFactor) return input.currentLevel === "aal2" ? "ok" : "challenge";
  return input.required ? "enroll" : "ok";
}

/** Where the /mfa page sends back to: a path on this site only, the console by default. */
export function safeNext(raw: unknown, locale: string): string {
  const fallback = `/${locale}/admin`;
  if (typeof raw !== "string") return fallback;
  const v = raw.trim();
  if (!v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\") || v.length > 500) return fallback;
  return v;
}
