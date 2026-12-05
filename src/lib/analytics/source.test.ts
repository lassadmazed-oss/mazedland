import { describe, expect, it } from "vitest";
import { classifySource, cleanHost, cleanLanding, cleanWord, landingFrom, SOURCE_CHANNELS } from "./source";

const OWN = ["mazed.immo", "www.mazed.immo", "mazedland.vercel.app"];
const FB_ANDROID = "Mozilla/5.0 (Linux; Android 13; SM-A135F) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.48.80;]";
const FB_IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 [FBAN/FBIOS;FBAV/480.0;FBBV/1;FBDV/iPhone14,5]";
const IG = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 340.0.0.22.109";
const MESSENGER = "Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/440.0;]";
const TIKTOK = "Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36 musical_ly_2023 BytedanceWebview/d8a21c6";
const CHROME = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36";

describe("the first page of a visit", () => {
  it("says nothing when the visitor came from another page of the site", () => {
    expect(landingFrom("https://www.mazed.immo/fr/annonces", "https://www.mazed.immo/fr", OWN)).toBeNull();
    expect(landingFrom("https://www.mazed.immo/fr", "https://mazed.immo/ar", OWN)).toBeNull();
  });

  it("keeps the referrer's host, never its path", () => {
    const l = landingFrom("https://www.mazed.immo/fr/annonces/x", "https://www.google.com/search?q=villa+sfax+tel+98123456", OWN);
    expect(l).toEqual({ land: true, ref: "google.com" });
    expect(JSON.stringify(l)).not.toContain("98123456");
  });

  it("reads the link's campaign words and notes a click id without keeping it", () => {
    const l = landingFrom(
      "https://www.mazed.immo/fr?utm_source=Facebook&utm_medium=paid_social&utm_campaign=Sfax%20D%C3%A9cembre&fbclid=IwAR0secretvalue",
      "",
      OWN,
    );
    expect(l).toEqual({ land: true, utm_source: "facebook", utm_medium: "paid_social", utm_campaign: "sfax_décembre", clk: "fb" });
    expect(JSON.stringify(l)).not.toContain("IwAR0");
    expect(landingFrom("/ar?gclid=abc", "", OWN)).toEqual({ land: true, clk: "g" });
  });

  it("is a landing with nothing to say when typed or opened from a favourite", () => {
    expect(landingFrom("https://www.mazed.immo/fr", "", OWN)).toEqual({ land: true });
  });

  it("reads an Android app as referrer", () => {
    expect(landingFrom("https://www.mazed.immo/fr", "android-app://com.google.android.gm/", OWN)).toEqual({ land: true, ref: "com.google.android.gm" });
  });
});

describe("the channel", () => {
  it("trusts the campaign words first", () => {
    expect(classifySource({ utm_source: "facebook", utm_medium: "cpc", ua: CHROME })).toEqual({ src: "facebook", paid: true });
    expect(classifySource({ utm_source: "fb_ads", ua: IG })).toEqual({ src: "facebook", paid: false });
    expect(classifySource({ utm_source: "ig" })).toEqual({ src: "instagram", paid: false });
    expect(classifySource({ utm_source: "newsletter" })).toEqual({ src: "email", paid: false });
    expect(classifySource({ utm_source: "affiche_sfax", utm_medium: "qr" })).toEqual({ src: "campaign", paid: false });
    expect(classifySource({ utm_source: "partenaire", utm_medium: "email" })).toEqual({ src: "email", paid: false });
    // « wa » is WhatsApp, « wall » is not.
    expect(classifySource({ utm_source: "wa" }).src).toBe("whatsapp");
    expect(classifySource({ utm_source: "wall" }).src).toBe("campaign");
  });

  it("then the click id, then the app the browser is in", () => {
    expect(classifySource({ clk: "fb", ua: CHROME })).toEqual({ src: "facebook", paid: false });
    expect(classifySource({ clk: "fb", ua: IG })).toEqual({ src: "instagram", paid: false });
    expect(classifySource({ clk: "g" })).toEqual({ src: "google", paid: true });
    expect(classifySource({ ua: FB_ANDROID })).toEqual({ src: "facebook", paid: false });
    expect(classifySource({ ua: FB_IOS })).toEqual({ src: "facebook", paid: false });
    expect(classifySource({ ua: MESSENGER })).toEqual({ src: "facebook", paid: false });
    expect(classifySource({ ua: IG })).toEqual({ src: "instagram", paid: false });
    expect(classifySource({ ua: TIKTOK })).toEqual({ src: "tiktok", paid: false });
  });

  it("then the referrer's host", () => {
    const by = (ref: string) => classifySource({ ref, ua: CHROME }).src;
    expect(by("m.facebook.com")).toBe("facebook");
    expect(by("l.facebook.com")).toBe("facebook");
    expect(by("com.facebook.katana")).toBe("facebook");
    expect(by("instagram.com")).toBe("instagram");
    expect(by("google.com")).toBe("google");
    expect(by("google.tn")).toBe("google");
    expect(by("com.google.android.googlequicksearchbox")).toBe("google");
    expect(by("bing.com")).toBe("search");
    expect(by("duckduckgo.com")).toBe("search");
    expect(by("chatgpt.com")).toBe("ai");
    expect(by("perplexity.ai")).toBe("ai");
    expect(by("t.co")).toBe("social");
    expect(by("wa.me")).toBe("whatsapp");
    expect(by("mail.google.com")).toBe("google");
    expect(by("tayara.tn")).toBe("referral");
    // Not fooled by a host that only contains a name.
    expect(by("facebook.com.evil.tn")).toBe("referral");
  });

  it("is « direct » with nothing at all", () => {
    expect(classifySource({ ua: CHROME })).toEqual({ src: "direct", paid: false });
    expect(classifySource({})).toEqual({ src: "direct", paid: false });
  });

  it("only ever names a known channel", () => {
    const inputs = [{}, { ref: "x.tn" }, { utm_source: "zzz" }, { clk: "fb" }, { ua: TIKTOK }];
    for (const i of inputs) expect(SOURCE_CHANNELS).toContain(classifySource(i).src);
  });
});

describe("on the server", () => {
  it("checks every field again", () => {
    // Markup loses its brackets (« <b>FB</b> » is no known word: a campaign); a bad host, an unknown click and a claimed channel go.
    expect(cleanLanding({ land: true, ref: "https://evil/<x>", utm_source: "<b>FB</b>", clk: "nope", src: "invented" }, null)).toEqual({
      land: true,
      src: "campaign",
      utm_source: "bfbb",
    });
    expect(cleanLanding({ land: true, utm_source: "FB", paid: true }, null)).toEqual({ land: true, src: "facebook", utm_source: "fb" });
    expect(cleanLanding({ ref: "google.com" }, null)).toBeNull();
  });

  it("cleans a host and a word", () => {
    expect(cleanHost("WWW.Google.COM.")).toBe("google.com");
    expect(cleanHost("localhost")).toBeUndefined();
    expect(cleanHost("a b.com")).toBeUndefined();
    expect(cleanWord("  Été 2026 / Sfax!! ")).toBe("été_2026_sfax");
    expect(cleanWord("x".repeat(200))).toHaveLength(60);
    expect(cleanWord("   ")).toBeUndefined();
    expect(cleanWord(5)).toBeUndefined();
  });
});
