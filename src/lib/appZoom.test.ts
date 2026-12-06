import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_NO_ZOOM_SCRIPT } from "./appZoom";

/** Runs the script against a stand-in for the page: its viewport tags, an installed app or a tab. */
function run(opts: { installed: boolean; content?: string | null; iphone?: boolean }) {
  const first = opts.content === undefined ? "width=device-width, initial-scale=1, maximum-scale=5, viewport-fit=cover" : opts.content;
  const tags: { content: string }[] = first === null ? [] : [{ content: first }];
  let observed: (() => void) | null = null;
  const element = (t: { content: string }) => ({
    getAttribute: () => t.content,
    setAttribute: (_: string, v: string) => {
      t.content = v;
    },
  });
  const document = { head: {}, querySelectorAll: () => tags.map(element) };
  const window = {
    matchMedia: (q: string) => ({ matches: opts.installed && !opts.iphone && q.includes("standalone") }),
    navigator: { standalone: opts.iphone ? opts.installed : undefined },
  };
  class MutationObserver {
    constructor(cb: () => void) {
      observed = cb;
    }
    observe() {}
  }
  new Function("window", "document", "MutationObserver", APP_NO_ZOOM_SCRIPT)(window, document, MutationObserver);
  return {
    get content() {
      return tags.length ? tags[0].content : null;
    },
    get all() {
      return tags.map((t) => t.content);
    },
    /** Next rewrites the first tag. */
    rewrite(v: string) {
      if (tags.length) tags[0].content = v;
      else tags.push({ content: v });
      observed?.();
    },
    /** Next adds a tag of its own, later in <head>. */
    add(v: string) {
      tags.push({ content: v });
      observed?.();
    },
    watching: () => observed !== null,
  };
}

describe("no page zoom in the installed app (2026-12-06)", () => {
  it("locks the zoom when the page opens as the installed app", () => {
    expect(run({ installed: true }).content).toBe("width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1, user-scalable=no");
  });

  it("locks it in the app added to an iPhone's home screen", () => {
    expect(run({ installed: true, iphone: true }).content).toMatch(/maximum-scale=1, user-scalable=no$/);
  });

  it("leaves a browser tab as it is: zoom up to 5×", () => {
    const tab = run({ installed: false });
    expect(tab.content).toBe("width=device-width, initial-scale=1, maximum-scale=5, viewport-fit=cover");
    expect(tab.watching()).toBe(false);
  });

  it("locks the second tag Next adds when the page comes alive: the browser follows the last one", () => {
    const app = run({ installed: true });
    app.add("width=device-width, initial-scale=1, maximum-scale=5, viewport-fit=cover");
    expect(app.all).toEqual([
      "width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1, user-scalable=no",
      "width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1, user-scalable=no",
    ]);
  });

  it("locks it again when Next rewrites the tag on a later page", () => {
    const app = run({ installed: true });
    app.rewrite("width=device-width, initial-scale=1, maximum-scale=5");
    expect(app.content).toBe("width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no");
  });

  it("does not touch a tag already locked, so watching it never loops", () => {
    const locked = "width=device-width, maximum-scale=1, user-scalable=no";
    const app = run({ installed: true, content: locked });
    expect(app.content).toBe(locked);
    // maximum-scale=1.5 is not 1.
    expect(run({ installed: true, content: "width=device-width, maximum-scale=1.5, user-scalable=no" }).content).toBe(
      "width=device-width, maximum-scale=1, user-scalable=no",
    );
  });

  it("waits for a tag that is not there yet, and never throws", () => {
    const app = run({ installed: true, content: null });
    expect(app.content).toBeNull();
    app.rewrite("width=device-width, initial-scale=1");
    expect(app.content).toBe("width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no");
    expect(() => new Function("window", "document", "MutationObserver", APP_NO_ZOOM_SCRIPT)({}, {}, undefined)).not.toThrow();
  });

  it("is in the page's head when the setting is on", () => {
    const layout = readFileSync("src/app/[locale]/layout.tsx", "utf8");
    expect(layout).toMatch(/app_no_zoom && <script dangerouslySetInnerHTML=\{\{ __html: APP_NO_ZOOM_SCRIPT \}\} \/>/);
  });
});

describe("the installed app on a tablet (2026-12-06)", () => {
  it("is not locked to portrait: Android shows such an app as a phone between two black bands", () => {
    for (const file of ["public/manifest.webmanifest", "public/admin.webmanifest"]) {
      const manifest = JSON.parse(readFileSync(file, "utf8")) as { orientation?: string };
      expect([undefined, "any"]).toContain(manifest.orientation);
    }
  });
});
