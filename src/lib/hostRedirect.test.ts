import { describe, expect, it } from "vitest";
import { aliasRedirect } from "./hostRedirect";

describe("aliasRedirect", () => {
  it("moves a page asked on mazedland.vercel.app to www.mazed.immo, path and query kept", () => {
    expect(aliasRedirect("mazedland.vercel.app", "/ar/annonces", "?deal=rent")).toBe("https://www.mazed.immo/ar/annonces?deal=rent");
    expect(aliasRedirect("MazedLand.Vercel.App", "/", "")).toBe("https://www.mazed.immo/");
    expect(aliasRedirect("mazedland.vercel.app:443", "/fr", "")).toBe("https://www.mazed.immo/fr");
  });

  it("leaves the real domain, a deployment's own address and local work alone", () => {
    expect(aliasRedirect("www.mazed.immo", "/fr", "")).toBeNull();
    expect(aliasRedirect("mazedland-p66v92t5j-lassad-757960fc.vercel.app", "/fr", "")).toBeNull();
    expect(aliasRedirect("localhost:3000", "/fr", "")).toBeNull();
    expect(aliasRedirect(null, "/fr", "")).toBeNull();
  });

  // The database cron jobs call mazedland.vercel.app/api/cron/… (2026-12-05).
  it("never moves an /api call", () => {
    expect(aliasRedirect("mazedland.vercel.app", "/api/cron/social-publish", "")).toBeNull();
    expect(aliasRedirect("mazedland.vercel.app", "/api", "")).toBeNull();
  });
});
