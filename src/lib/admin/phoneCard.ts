/**
 * « Par téléphone » (2026-12-02, the owner: « anyone who calls us, by their
 * number we see who they are and every annonce they have, to take one down
 * when it is sold »). The pure part: how a typed number becomes the key the
 * database is searched with, and how annonces are grouped on the card.
 */

/** Fewer digits than this match too many numbers to mean anyone. */
export const PHONE_MIN_DIGITS = 6;

/**
 * The digits to look for: the last eight of a Tunisian number (« +216 55 180
 * 705 », « 0021655180705 », « 55180705 » are one number — the database keeps
 * them as « +21655180705 » or « 55180705 »), or all of them when fewer. Null
 * when it is not a number, or too short.
 */
export function phoneKey(input: string | null | undefined): string | null {
  const text = (input ?? "").trim();
  if (!text || /[a-zA-Z؀-ۿ]/.test(text)) return null;
  const digits = text.replace(/\D/g, "");
  if (digits.length < PHONE_MIN_DIGITS) return null;
  return digits.length > 8 ? digits.slice(-8) : digits;
}

/** « +216 55 180 705 » for a Tunisian number; anything else as written. */
export function formatTnPhone(phone: string | null | undefined): string {
  const d = (phone ?? "").replace(/\D/g, "");
  const local = d.length === 11 && d.startsWith("216") ? d.slice(3) : d;
  return local.length === 8 ? `+216 ${local.slice(0, 2)} ${local.slice(2, 5)} ${local.slice(5)}` : (phone ?? "").trim();
}

/** The order the card lists annonces in: what is online first, what is over last. */
export const LISTING_STATUS_ORDER = [
  "published",
  "pending_review",
  "pending_payment",
  "draft",
  "sold",
  "rented",
  "expired",
  "archived",
  "rejected",
] as const;

/** Annonces grouped by status, in LISTING_STATUS_ORDER, any other status last; each group newest first. */
export function groupByStatus<T extends { status: string; published_at: string | null; created_at: string }>(rows: readonly T[]): { status: string; rows: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const list = groups.get(r.status) ?? [];
    list.push(r);
    groups.set(r.status, list);
  }
  const rank = (s: string) => {
    const i = (LISTING_STATUS_ORDER as readonly string[]).indexOf(s);
    return i < 0 ? LISTING_STATUS_ORDER.length : i;
  };
  const when = (r: T) => r.published_at ?? r.created_at;
  return [...groups.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
    .map(([status, list]) => ({ status, rows: [...list].sort((x, y) => when(y).localeCompare(when(x))) }));
}
