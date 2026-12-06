import { describe, expect, it } from "vitest";
import { PHOTO_WIDTHS, photoWidthFor } from "./photoSizes";
import { PHOTO_DENSITY_CHOICES, capPhotoDensity } from "./photoDensity";

/** The CSS width a `sizes` list gives on a phone of this density, read like a browser (no width condition matches). */
function phoneSlot(sizes: string, dpr: number): number {
  for (const part of sizes.split(/,\s*(?![^()]*\))/)) {
    const m = part.match(/^\(min-resolution:([\d.]+)dppx\) calc\((\d+)px\*([\d.]+)\)$/);
    if (m) {
      if (dpr >= Number(m[1])) return Number(m[2]) * Number(m[3]);
      continue;
    }
    if (part.startsWith("(")) continue;
    return Number(part.replace("px", ""));
  }
  throw new Error("no entry");
}

describe("capPhotoDensity", () => {
  it("adds two steps for dense screens before the phone's own width", () => {
    expect(capPhotoDensity("(min-width: 1024px) 300px, 264px", 2)).toBe(
      "(min-width: 1024px) 300px, (min-resolution:2.9dppx) calc(264px*.69), (min-resolution:2.4dppx) calc(264px*.833), 264px",
    );
    expect(capPhotoDensity("100vw", 2)).toBe("(min-resolution:2.9dppx) calc(100vw*.69), (min-resolution:2.4dppx) calc(100vw*.833), 100vw");
  });

  it("gives a home card the 640 px file on today's phones, where it got the 1080 px one", () => {
    const capped = capPhotoDensity("(min-width: 1024px) 300px, 264px", 2)!;
    for (const dpr of [2.625, 2.75, 3, 3.5]) {
      expect(photoWidthFor(264 * dpr)).toBe(1080);
      expect(photoWidthFor(phoneSlot(capped, dpr) * dpr)).toBe(640);
    }
    // A 2× phone asked for 528 px before and still does.
    expect(phoneSlot(capped, 2) * 2).toBe(528);
  });

  it("gives the annonce's photo the 1080 px file where it got the 1600 px one", () => {
    const capped = capPhotoDensity("(min-width: 1024px) 1100px, 100vw", 2)!;
    const vw = (w: number) => capped.replace(/(\d+)vw/g, (_, n) => `${(Number(n) * w) / 100}px`);
    expect(photoWidthFor(412 * 2.625)).toBe(1600);
    expect(photoWidthFor(phoneSlot(vw(412), 2.625) * 2.625)).toBe(1080);
    expect(photoWidthFor(390 * 3)).toBe(1600);
    expect(photoWidthFor(phoneSlot(vw(390), 3) * 3)).toBe(1080);
  });

  it("never asks for fewer than about 2 pixels per CSS pixel", () => {
    const capped = capPhotoDensity("264px", 2)!;
    // From the plainest screen to the densest phone sold (3.5×).
    for (let dpr = 1; dpr <= 3.5; dpr += 0.125) {
      const px = phoneSlot(capped, dpr) * dpr;
      expect(px / 264).toBeGreaterThanOrEqual(Math.min(dpr, 2) - 0.01);
      expect(px / 264).toBeLessThanOrEqual(2.42);
    }
  });

  it("caps higher or not at all on phones for the console's other choices", () => {
    expect(capPhotoDensity("264px", 2.5)).toBe("(min-resolution:3.625dppx) calc(264px*.69), (min-resolution:3dppx) calc(264px*.833), 264px");
    // At 3, the first step starts at 3.6×: no phone sold is that dense.
    expect(capPhotoDensity("264px", 3)).toMatch(/^\(min-resolution:4.35dppx\).*\(min-resolution:3.6dppx\)/);
    expect(PHOTO_DENSITY_CHOICES).toContain(2);
  });

  it("leaves alone what it cannot read or has already capped", () => {
    expect(capPhotoDensity(undefined, 2)).toBeUndefined();
    expect(capPhotoDensity("", 2)).toBe("");
    expect(capPhotoDensity("(max-width: 600px) 100vw", 2)).toBe("(max-width: 600px) 100vw");
    const once = capPhotoDensity("264px", 2)!;
    expect(capPhotoDensity(once, 2)).toBe(once);
    expect(capPhotoDensity("264px", 0)).toBe("264px");
    expect(capPhotoDensity("264px", Number.NaN)).toBe("264px");
  });

  it("splits only on the commas between entries", () => {
    expect(capPhotoDensity("(min-width: 640px) min(45vw, 300px), min(92vw, 400px)", 2)).toBe(
      "(min-width: 640px) min(45vw, 300px), (min-resolution:2.9dppx) calc(min(92vw, 400px)*.69), (min-resolution:2.4dppx) calc(min(92vw, 400px)*.833), min(92vw, 400px)",
    );
  });

  it("only ever lands on a size that is made", () => {
    expect(PHOTO_WIDTHS).toEqual([384, 640, 1080, 1600]);
  });
});
