/**
 * Where a visitor came from (2026-12-05): Facebook, Instagram, Google, a
 * campaign link… counted by the site itself, beside Google's report.
 *
 * Two halves, both pure:
 *  - `landingFrom` runs in the browser on the first page of a visit. It reads
 *    the referrer's host (never its path) and the link's utm_* words, notes
 *    whether a click id was there (fbclid, gclid…, never its value), and says
 *    nothing when the previous page was the site's own.
 *  - `cleanLanding` runs on the server: it checks every field again and adds
 *    the channel (`src`), from the campaign words, the click id, the in-app
 *    browser (Facebook and Instagram open links in their own) or the host.
 *
 * Nothing here names a person: a host, campaign words, a channel.
 */

/** The channels the console groups visitors by, in the order it lists them when tied. */
export const SOURCE_CHANNELS = [
  "facebook",
  "instagram",
  "tiktok",
  "whatsapp",
  "google",
  "search",
  "ai",
  "social",
  "email",
  "campaign",
  "referral",
  "direct",
] as const;
export type SourceChannel = (typeof SOURCE_CHANNELS)[number];

/** The click ids an ad or a social network adds to a link, by the network they name. */
const CLICK_IDS: Record<string, Click> = {
  fbclid: "fb",
  igshid: "ig",
  gclid: "g",
  gbraid: "g",
  wbraid: "g",
  ttclid: "tt",
  msclkid: "ms",
};
type Click = "fb" | "ig" | "g" | "tt" | "ms";
const CLICKS: ReadonlySet<string> = new Set(Object.values(CLICK_IDS));

/** What the first page of a visit sends with its page view. */
export type LandingParams = {
  land: true;
  ref?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  clk?: Click;
};

const HOST = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)+$/;
const WORD_MAX = 60;

/** A campaign word as stored: lower case, letters, digits and - _ . + only, 60 characters at most. */
export function cleanWord(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}._+\- ]+/gu, "")
    .replace(/\s+/g, "_")
    .slice(0, WORD_MAX);
  return s || undefined;
}

/** A host as stored: lower case, no « www. », a real host name; anything else is dropped. */
export function cleanHost(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const h = v.trim().toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  return h.length <= 100 && HOST.test(h) ? h : undefined;
}

/** The host a referrer names, `android-app://com.google.android.gm/` included. */
function referrerHost(referrer: string): string | undefined {
  if (!referrer) return undefined;
  try {
    return cleanHost(new URL(referrer).hostname);
  } catch {
    return undefined;
  }
}

/**
 * The landing facts of a page, or null when the visitor came from another
 * page of the site (a full page load between two pages is not a new visit).
 * `ownHosts`: the site's hosts, compared without « www. ».
 */
export function landingFrom(href: string, referrer: string, ownHosts: readonly string[]): LandingParams | null {
  const own = new Set(ownHosts.map((h) => cleanHost(h)).filter(Boolean));
  const ref = referrerHost(referrer);
  if (ref && own.has(ref)) return null;
  const out: LandingParams = { land: true };
  if (ref) out.ref = ref;
  let query: URLSearchParams;
  try {
    query = new URL(href, "https://x.invalid").searchParams;
  } catch {
    return out;
  }
  const source = cleanWord(query.get("utm_source"));
  const medium = cleanWord(query.get("utm_medium"));
  const campaign = cleanWord(query.get("utm_campaign"));
  if (source) out.utm_source = source;
  if (medium) out.utm_medium = medium;
  if (campaign) out.utm_campaign = campaign;
  for (const [name, click] of Object.entries(CLICK_IDS)) {
    if (query.has(name)) {
      out.clk = click;
      break;
    }
  }
  return out;
}

// ── The channel ──────────────────────────────────────────────────────────────

/** A utm_source word: the name alone or followed by « . _ - + » (« fb_ads », « facebook.com »), never « wall » for « wa ». */
const word = (names: string) => new RegExp(`^(?:${names})(?:$|[._+-])`);

/** utm_source words, by the channel they mean. */
const SOURCE_WORDS: [RegExp, SourceChannel][] = [
  [word("fb|facebook|meta|messenger|m\\.facebook|l\\.facebook|lm\\.facebook"), "facebook"],
  [word("ig|insta|instagram"), "instagram"],
  [word("tt|tiktok"), "tiktok"],
  [word("wa|whatsapp"), "whatsapp"],
  [word("google|adwords|gads"), "google"],
  [word("bing|yahoo|duckduckgo|ecosia|qwant|yandex|baidu|brave"), "search"],
  [word("chatgpt|openai|perplexity|gemini|copilot|claude"), "ai"],
  [word("twitter|x|linkedin|youtube|snapchat|pinterest|telegram|reddit|threads"), "social"],
  [word("email|e-mail|mail|newsletter|sms|brevo|mailchimp"), "email"],
];

/** Referrer hosts, by the channel they mean (tested on the host's end). */
const HOSTS: [RegExp, SourceChannel][] = [
  // An Android app as referrer is its package name (android-app://com.facebook.katana/).
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$|^com\.facebook\.(katana|orca|lite|mlite)$/, "facebook"],
  [/(^|\.)(instagram\.com)$|^com\.instagram\.(android|lite)$/, "instagram"],
  [/(^|\.)(tiktok\.com)$|^com\.(zhiliaoapp\.musically|ss\.android\.ugc\.trill)$/, "tiktok"],
  [/(^|\.)(whatsapp\.com|wa\.me)$|^com\.whatsapp/, "whatsapp"],
  [/(^|\.)google\.[a-z.]+$|^com\.google\.android\.(googlequicksearchbox|gm)$/, "google"],
  [/(^|\.)(bing\.com|yahoo\.com|duckduckgo\.com|ecosia\.org|qwant\.com|yandex\.[a-z.]+|baidu\.com|search\.brave\.com)$/, "search"],
  [/(^|\.)(chatgpt\.com|openai\.com|perplexity\.ai|gemini\.google\.com|copilot\.microsoft\.com|claude\.ai)$/, "ai"],
  [/(^|\.)(t\.co|twitter\.com|x\.com|linkedin\.com|lnkd\.in|youtube\.com|snapchat\.com|pinterest\.[a-z.]+|t\.me|telegram\.org|reddit\.com|threads\.net)$/, "social"],
  [/(^|\.)(mail\.google\.com|outlook\.(live|office)\.com|mail\.yahoo\.com)$/, "email"],
];

/** In-app browsers say which app they are in; Facebook and Instagram often send no referrer. */
function inAppChannel(ua: string | null | undefined): SourceChannel | null {
  if (!ua) return null;
  if (/Instagram/i.test(ua)) return "instagram";
  if (/FBAN|FBAV|FB_IAB|FBIOS|FB4A|FBSV|MessengerFor|Orca-Android/i.test(ua)) return "facebook";
  if (/musical_ly|BytedanceWebview|TikTok|trill_/i.test(ua)) return "tiktok";
  if (/Snapchat|LinkedInApp|Pinterest|Twitter/i.test(ua)) return "social";
  return null;
}

const PAID_MEDIUM = /^(cpc|ppc|paid|paid_?social|paidsocial|ads?|display|sponsored|boost(ed)?|cpm)$/;
const EMAIL_MEDIUM = /^(email|e-mail|newsletter|sms)$/;

/**
 * The channel of a landing, and whether it was paid for: the campaign words
 * first (the owner wrote them), then a click id, then the app the browser is
 * in, then the referrer's host; nothing at all is « direct ».
 */
export function classifySource(input: {
  ref?: string;
  utm_source?: string;
  utm_medium?: string;
  clk?: string;
  ua?: string | null;
}): { src: SourceChannel; paid: boolean } {
  const medium = input.utm_medium ?? "";
  const paid = PAID_MEDIUM.test(medium) || input.clk === "g" || input.clk === "ms";
  if (input.utm_source) {
    for (const [re, ch] of SOURCE_WORDS) if (re.test(input.utm_source)) return { src: ch, paid };
    return { src: EMAIL_MEDIUM.test(medium) ? "email" : "campaign", paid };
  }
  if (EMAIL_MEDIUM.test(medium)) return { src: "email", paid };
  switch (input.clk) {
    case "fb":
      return { src: inAppChannel(input.ua) === "instagram" ? "instagram" : "facebook", paid };
    case "ig":
      return { src: "instagram", paid };
    case "g":
      return { src: "google", paid };
    case "tt":
      return { src: "tiktok", paid };
    case "ms":
      return { src: "search", paid };
  }
  const app = inAppChannel(input.ua);
  if (app) return { src: app, paid };
  if (input.ref) {
    for (const [re, ch] of HOSTS) if (re.test(input.ref)) return { src: ch, paid };
    return { src: "referral", paid };
  }
  return { src: "direct", paid };
}

/** The landing fields a page view may carry; every other event loses them. */
export const LANDING_KEYS = ["land", "ref", "utm_source", "utm_medium", "utm_campaign", "clk", "src", "paid"] as const;

/**
 * A page view's landing fields, checked on the server and classified, or
 * null when it carries none (`land` is not true). Pure.
 */
export function cleanLanding(
  p: Record<string, unknown>,
  ua: string | null | undefined,
): { land: true; src: SourceChannel; paid?: true; ref?: string; utm_source?: string; utm_medium?: string; utm_campaign?: string } | null {
  if (p.land !== true) return null;
  const ref = cleanHost(p.ref);
  const utm_source = cleanWord(p.utm_source);
  const utm_medium = cleanWord(p.utm_medium);
  const utm_campaign = cleanWord(p.utm_campaign);
  const clk = typeof p.clk === "string" && CLICKS.has(p.clk) ? p.clk : undefined;
  const { src, paid } = classifySource({ ref, utm_source, utm_medium, clk, ua });
  return {
    land: true,
    src,
    ...(paid ? { paid: true as const } : {}),
    ...(ref ? { ref } : {}),
    ...(utm_source ? { utm_source } : {}),
    ...(utm_medium ? { utm_medium } : {}),
    ...(utm_campaign ? { utm_campaign } : {}),
  };
}
