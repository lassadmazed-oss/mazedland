/**
 * Browser errors that are not ours and that nobody can fix from here.
 *
 * Every production error rings the admins' bell (0185), so a message that comes from
 * the visitor's app or an extension, not from the site, costs attention and teaches
 * the owner to ignore the real ones. The client-error sink drops these before they
 * reach the log. Keep the list short and exact: a pattern here hides that error for
 * good, so only add one once its source is known.
 */
const FOREIGN: readonly RegExp[] = [
  // The Android WebView bridge of an in-app browser (Facebook, Messenger, Instagram…)
  // after the app closed its end: seen on every visit that came from a Facebook post.
  /Error invoking postMessage: Java object is gone/i,
  // A browser extension or reader that parses the page's JSON-LD and trips on one
  // block without an @context.
  /\[["']@context["']\]\.toLowerCase/i,
  // A harmless notice: the browser skipped a frame of layout, nothing is broken.
  /ResizeObserver loop (?:limit exceeded|completed with undelivered notifications)/i,
  // A script from another origin failed and the browser hides why: nothing to read.
  /^(?:Uncaught )?Script error\.?$/i,
  // React found a part of the page it could not take over from the HTML the browser
  // holds — a translator or in-app browser changed it, or the download was cut — and
  // drew that part itself; the visitor sees the page. Seen on the home page from one
  // Android that also raised #418 and from Facebook's iOS browser. A server render
  // that really failed is logged on the server (instrumentation.ts), not here.
  /Minified React error #419\b/,
  // Its twin for text (#418, « the server rendered text didn't match the client »),
  // for the same reasons and recovered the same way: React draws that part itself.
  // 22 in 30 days (2026-12-02) against ~11 700 page views, from Android Chrome,
  // iPhone, Edge, a 2018 Firefox, on /fr and /ar annonces alike; never in a clean
  // browser here. A real mismatch of ours would show on every visit, in development.
  /Minified React error #418\b/,
  // A browser extension talking to its own page script: the page asked it something
  // (« chrome: call method ») and it never answered, or it promised an answer and the
  // channel closed first. Both come from the visitor's extensions, never from our code
  // (the phrases are nowhere in this repo), carry no stack, and showed up on /fr/admin
  // and a Facebook-shared annonce from one Edge with extensions, then on the home page.
  /Window message ["'][^"']*["'] timed out/i,
  /A listener indicated an asynchronous response by returning true, but the message channel closed/i,
  // The iOS twin of the Android bridge above: Facebook's in-app browser on iPhone runs
  // its own script in the page and calls its app through `window.webkit.messageHandlers`,
  // which is gone or not there yet (2026-11-15, an annonce opened from a « Mazed » post,
  // FBIOS on iOS 18.7). The site never touches `window.webkit`.
  /evaluating 'window\.webkit\.messageHandlers/i,
  // Brave's own crypto wallet on iPhone: the browser runs its script in every page and
  // it sets `window.ethereum.selectedAddress` before `window.ethereum` exists (2026-12-06,
  // an annonce opened from a « Mazed » post, Brave on iOS 18.7, stack « global code » at
  // the page's line 1). The site never touches `window.ethereum`.
  /window\.ethereum\.selectedAddress/i,
];

/**
 * Where the error was raised, when that is not our page: the script an in-app
 * browser (Facebook, Instagram, Messenger on iOS) injects into every page it
 * opens is reported as `iabjs://…` (« browser_declutter »: « Unexpected end of
 * input » on visits from a Facebook post). Our own scripts are https://www.mazed.immo/….
 */
export function isForeignSource(source: unknown): boolean {
  return typeof source === "string" && /^iabjs:\/\//i.test(source);
}

/**
 * Raised inside a browser extension: the first script the stack names is the
 * extension's own (chrome-extension://, moz-extension://, safari-web-extension://).
 * One Windows Chrome with extensions logged six in a minute (2026-12-01): « reading
 * 'M_ID' » from one, « Failed to connect to MetaMask » from MetaMask.
 */
export function isExtensionStack(stack: unknown): boolean {
  if (typeof stack !== "string") return false;
  const first = /(?:https?|chrome-extension|moz-extension|safari-(?:web-)?extension|iabjs):\/\/[^\s)]+/i.exec(stack);
  return first !== null && !/^https?:/i.test(first[0]);
}

/**
 * A page that was open while a new version went up asks for a script of the old
 * version, which is no longer there: « Failed to load chunk /_next/static/… »
 * (Turbopack) or « Loading chunk 123 failed » (webpack). It happens to a few
 * visitors after every deploy and fixes itself on the next load.
 *
 * Only when it comes from an <Optional> part of the page (the bell, the popups:
 * kind « optional-boundary »): that part is simply left out and the page works,
 * so nobody saw anything break. The same message from anywhere else (the page's own
 * error screen, an unhandled rejection) is kept: there a visitor may have seen a
 * broken page, and a real CDN failure would show up there too.
 */
export function isStaleChunkInOptionalPart(kind: unknown, message: unknown): boolean {
  if (kind !== "optional-boundary" || typeof message !== "string") return false;
  return /Failed to load chunk \/_next\/static\/|Loading chunk [\w-]+ failed|ChunkLoadError/i.test(message);
}

/** True when the message is browser or app noise that the error log should not keep. */
export function isForeignNoise(message: unknown): boolean {
  if (typeof message !== "string") return false;
  return FOREIGN.some((re) => re.test(message));
}
