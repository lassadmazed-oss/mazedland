import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { governorateCounts } from "./feed";

describe("the home map's counts (2026-12-01)", () => {
  it("reads one row per governorate, bigint counts arriving as strings or numbers", () => {
    expect(governorateCounts([{ governorate: "Tunis", n: "640" }, { governorate: "Sfax", n: 212 }, { governorate: null, n: 3 }, { governorate: "Kef", n: 0 }])).toEqual({ Tunis: 640, Sfax: 212 });
    expect(governorateCounts(null)).toEqual({});
  });
  it("no longer reads one row per annonce: PostgREST stops at 1 000 rows", () => {
    const src = readFileSync("src/lib/home/feed.ts", "utf8");
    expect(src).toContain('rpc("published_counts_by_governorate")');
    expect(src).not.toMatch(/select\("governorate"\)[\s\S]{0,80}limit\(5000\)/);
  });
});
