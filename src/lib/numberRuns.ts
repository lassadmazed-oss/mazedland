/**
 * The numbers inside an Arabic text that the browser would show backwards.
 *
 * Sellers (and the team's assistant) write « الثمن 45 000 دينار » and
 * « 98 200 431 » with an ordinary space between the groups. In a right-to-left
 * paragraph the bidi algorithm lays out each group on its own, right to left:
 * the reader sees « 000 45 » and « 431 200 98 », and « +216 » becomes
 * « 216+ » (2026-12-21, the owner: « flipped numbers in the description, the
 * price and the phone »). A dot, a slash or a no-break space between the
 * groups keeps them together; a space or a dash does not.
 *
 * `numberRuns` cuts a text into plain pieces and number runs; the screens wrap
 * each run in <Ltr> (components/ui/LtrNumbers.tsx). The stored text is never
 * changed. A text with no Arabic letter comes back whole: a French paragraph
 * already lays its numbers out left to right.
 */

export type TextPiece = { text: string; ltr: boolean };

const ARABIC_LETTER = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

// Latin, Arabic-Indic and Persian digits.
const D = "0-9\u0660-\u0669\u06F0-\u06F9";

/**
 * A run: a number with « + » and its groups, whatever their size
 * (« +216 98 200 431 », « +33 6 52 61 25 86 », « +216 » alone); or a group of
 * digits, then groups of at least two digits joined by one space, no-break
 * space, dot or dash (« 45 000 », « 98 200 431 », « 1 200 000 »). Without the
 * « + », a second group of one digit is left out, so « 2 3 » (two numbers)
 * stays as the writer ordered it.
 */
const SEP = "[ \\u00a0.\\-]";
const RUN = new RegExp(`\\+[${D}]+(?:${SEP}[${D}]+)*|[${D}]+(?:${SEP}[${D}]{2,})+`, "g");

const LETTER = /\p{L}/u;

// Only these flip: a space or a dash between groups, or a leading « + ».
const FLIPS = /[ \-]|^\+/;

// A run glued to a Latin word (« S+3 120 », « MZ-00042 ») is that word's, and
// already reads left to right. Arabic glued to it (« 45 000د ») is not.
const WORD_CHAR = new RegExp(`[A-Za-z\\u00C0-\\u024F_${D}]`);

export function numberRuns(text: string): TextPiece[] {
  if (!text || !ARABIC_LETTER.test(text)) return [{ text, ltr: false }];
  const out: TextPiece[] = [];
  let last = 0;
  for (const m of text.matchAll(RUN)) {
    let start = m.index ?? 0;
    let run = m[0];
    const end = start + run.length;
    // « س+2 » (S+2 written in Arabic): the « + » is the word's, and the
    // Arabic order is already right. Only the digits after it may still flip.
    // (« S+3 120 » glued to a Latin letter is skipped whole, below.)
    if (run.startsWith("+") && start > 0 && LETTER.test(text[start - 1]) && !WORD_CHAR.test(text[start - 1])) {
      start += 1;
      run = run.slice(1);
    }
    const before = start > 0 ? text[start - 1] : "";
    const after = end < text.length ? text[end] : "";
    // « MZ-00042 »: the dash or dot before the digits belongs to that word too.
    const glued = /[-./]/.test(before) && start > 1 && WORD_CHAR.test(text[start - 2]);
    if (!FLIPS.test(run) || glued || (before && WORD_CHAR.test(before)) || (after && WORD_CHAR.test(after))) continue;
    if (start > last) out.push({ text: text.slice(last, start), ltr: false });
    out.push({ text: run, ltr: true });
    last = end;
  }
  if (last === 0) return [{ text, ltr: false }];
  if (last < text.length) out.push({ text: text.slice(last), ltr: false });
  return out;
}
