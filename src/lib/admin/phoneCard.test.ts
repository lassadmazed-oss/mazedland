import { describe, it, expect } from "vitest";
import { formatTnPhone, groupByStatus, phoneKey } from "./phoneCard";

describe("« Par téléphone » (2026-12-02)", () => {
  it("reads a number however it is typed, as its last eight digits", () => {
    expect(phoneKey("+216 55 180 705")).toBe("55180705");
    expect(phoneKey("0021655180705")).toBe("55180705");
    expect(phoneKey("55 180 705")).toBe("55180705");
    expect(phoneKey("55-180-705")).toBe("55180705");
    expect(phoneKey("180705")).toBe("180705");
    expect(phoneKey("12345")).toBeNull();
    expect(phoneKey("MZ-03457")).toBeNull();
    expect(phoneKey("")).toBeNull();
  });
  it("writes a Tunisian number the usual way", () => {
    expect(formatTnPhone("+21655180705")).toBe("+216 55 180 705");
    expect(formatTnPhone("55180705")).toBe("+216 55 180 705");
    expect(formatTnPhone("+33612345678")).toBe("+33612345678");
  });
  it("lists what is online first, what is over last, each group newest first", () => {
    const rows = [
      { id: "a", status: "sold", published_at: "2026-11-01", created_at: "2026-11-01" },
      { id: "b", status: "published", published_at: "2026-11-10", created_at: "2026-11-10" },
      { id: "c", status: "draft", published_at: null, created_at: "2026-11-20" },
      { id: "d", status: "published", published_at: "2026-11-25", created_at: "2026-11-25" },
    ];
    const g = groupByStatus(rows);
    expect(g.map((x) => x.status)).toEqual(["published", "draft", "sold"]);
    expect(g[0].rows.map((r) => r.id)).toEqual(["d", "b"]);
  });
});
