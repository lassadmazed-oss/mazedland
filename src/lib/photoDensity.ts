/**
 * Photos no sharper than a phone's screen can show.
 *
 * A phone packs 2.6 to 3.5 screen pixels into each CSS pixel, and the browser
 * picks a photo's file from that: a home card 264 px wide asked for 693 px on
 * most Androids and got the 1080 px file (≈ 65 kB) where the 640 px one
 * (≈ 29 kB) looks the same in the hand; the annonce's photo, 412 px wide,
 * asked for 1 081 px and got the 1 600 px file (2026-12-06, measured on the
 * live site). Past about twice the CSS width nobody sees a difference in a
 * photo, and the file is twice as heavy.
 *
 * So on a dense screen the phone's own entry of `sizes` (the last one, with no
 * condition) says the photo is a little narrower than it is, which caps the
 * pixels asked for at about `max` per CSS pixel:
 *
 *     (min-width: 1024px) 300px, 264px
 *  →  (min-width: 1024px) 300px,
 *     (min-resolution:2.9dppx) calc(264px*.69),   3× and 3.5× screens → 2.0–2.4 px
 *     (min-resolution:2.4dppx) calc(264px*.833),  2.4× to 2.9×        → 2.0–2.4 px
 *     264px                                        up to 2.4×: as before
 *
 * The photo is still drawn 264 px wide: `sizes` only chooses the file. A
 * browser that does not know `resolution` in a condition takes the plain width,
 * as before. The setting `photo_max_density` sets `max`; at 3 no phone is
 * capped.
 */

/** The values the console offers for `photo_max_density`. */
export const PHOTO_DENSITY_CHOICES = [2, 2.5, 3] as const;

const round = (n: number) => String(Math.round(n * 1000) / 1000).replace(/^0\./, ".");

/** `sizes` split on its top-level commas: a comma inside min(), max() or clamp() is not a separator. */
function entries(sizes: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < sizes.length; i++) {
    const ch = sizes[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      out.push(sizes.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(sizes.slice(start).trim());
  return out.filter(Boolean);
}

/** `sizes` that asks dense screens for at most about `max` pixels per CSS pixel; unchanged when there is nothing to cap. */
export function capPhotoDensity(sizes: string | undefined, max: number): string | undefined {
  if (!sizes || !(max >= 1)) return sizes;
  const parts = entries(sizes);
  const phone = parts[parts.length - 1];
  // No plain last entry (the list ends on a condition), or already capped: as it is.
  if (!phone || phone.startsWith("(") || /resolution/i.test(sizes)) return sizes;
  const step = (at: number) => `(min-resolution:${round(at)}dppx) calc(${phone}*${round(max / at)})`;
  return [...parts.slice(0, -1), step(max * 1.45), step(max * 1.2), phone].join(", ");
}
