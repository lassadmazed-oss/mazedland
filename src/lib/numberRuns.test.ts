import { describe, it, expect } from "vitest";
import { numberRuns } from "./numberRuns";

const runs = (s: string) => numberRuns(s).filter((p) => p.ltr).map((p) => p.text);
const joined = (s: string) => numberRuns(s).map((p) => p.text).join("");

describe("numberRuns", () => {
  it("keeps a price grouped with spaces in one run", () => {
    expect(runs("الثمن 45 000 دينار.")).toEqual(["45 000"]);
    expect(runs("السعر المطلوب 1 200 000 دينار تونسي")).toEqual(["1 200 000"]);
  });

  it("keeps a phone number in one run, with its +216", () => {
    expect(runs("للاتصال 98 200 431 أو 92 003 793")).toEqual(["98 200 431", "92 003 793"]);
    expect(runs("كلمني على +216 98 200 431")).toEqual(["+216 98 200 431"]);
    expect(runs("الهاتف 98-200-431")).toEqual(["98-200-431"]);
    expect(runs("نمرة +21698200431")).toEqual(["+21698200431"]);
    // A foreign number, groups of one digit included.
    expect(runs("للتواصل عبر الواتساب: +33 6 52 61 25 86")).toEqual(["+33 6 52 61 25 86"]);
  });

  it("catches Arabic letters glued to the number", () => {
    expect(runs("الثمن45 000د")).toEqual(["45 000"]);
  });

  it("leaves numbers that already read right", () => {
    // A dot, a slash or a no-break space keeps the groups together already.
    expect(runs("الهاتف 98.200.431")).toEqual([]);
    expect(runs("بتاريخ 21/12/2026")).toEqual([]);
    expect(runs("الثمن 45\u00a0000 د.ت")).toEqual([]);
    // Two numbers, not one: the writer's order stays.
    expect(runs("فيها 2 3 بيوت")).toEqual([]);
    // Glued to a Latin word: S+3, a reference.
    expect(runs("شقة S+3 120 م²")).toEqual([]);
    expect(runs("شقة S+2 · حي الزهور")).toEqual([]);
    // S+2 written in Arabic: the Arabic order is already right.
    expect(runs("شقة س+2 · حي الزهور")).toEqual([]);
    expect(runs("المرجع MZ-00042 22")).toEqual([]);
  });

  it("returns a text without Arabic whole", () => {
    expect(numberRuns("Prix : 45 000 DT, tél. 98 200 431")).toEqual([{ text: "Prix : 45 000 DT, tél. 98 200 431", ltr: false }]);
    expect(numberRuns("")).toEqual([{ text: "", ltr: false }]);
  });

  it("never loses or adds a character", () => {
    for (const s of [
      "🏡 للبيع دار\nالثمن 250 000 دينار\nللاتصال: 98 200 431 – Bureau",
      "+216 98 200 431 كلمني",
      "شقة 120 م² بـ 1 200 د في الشهر",
    ]) {
      expect(joined(s)).toBe(s);
    }
  });

  it("does not cross a line break", () => {
    expect(runs("الثمن 45\n000 دينار")).toEqual([]);
  });
});
