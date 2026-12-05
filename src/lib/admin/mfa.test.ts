import { describe, expect, it } from "vitest";
import { hasVerifiedTotp, mfaVerdict, safeNext } from "./mfa";

describe("mfaVerdict", () => {
  it("asks the code of an admin who set up the app, until the session is aal2", () => {
    expect(mfaVerdict({ currentLevel: "aal1", hasFactor: true, required: false })).toBe("challenge");
    expect(mfaVerdict({ currentLevel: null, hasFactor: true, required: true })).toBe("challenge");
    expect(mfaVerdict({ currentLevel: "aal2", hasFactor: true, required: false })).toBe("ok");
  });

  it("sends to the setup only when the console requires it", () => {
    expect(mfaVerdict({ currentLevel: "aal1", hasFactor: false, required: true })).toBe("enroll");
    expect(mfaVerdict({ currentLevel: "aal1", hasFactor: false, required: false })).toBe("ok");
  });
});

describe("hasVerifiedTotp", () => {
  it("counts a verified app factor only", () => {
    expect(hasVerifiedTotp({ factors: [{ factor_type: "totp", status: "verified" }] })).toBe(true);
    expect(hasVerifiedTotp({ factors: [{ factor_type: "totp", status: "unverified" }] })).toBe(false);
    expect(hasVerifiedTotp({ factors: [{ factor_type: "phone", status: "verified" }] })).toBe(false);
    expect(hasVerifiedTotp({ factors: null })).toBe(false);
    expect(hasVerifiedTotp(null)).toBe(false);
  });
});

describe("safeNext", () => {
  it("keeps a path on this site, else the console", () => {
    expect(safeNext("/ar/admin/annonces?x=1", "ar")).toBe("/ar/admin/annonces?x=1");
    expect(safeNext("https://evil.example", "fr")).toBe("/fr/admin");
    expect(safeNext("//evil.example", "fr")).toBe("/fr/admin");
    expect(safeNext("/\\evil.example", "fr")).toBe("/fr/admin");
    expect(safeNext(undefined, "ar")).toBe("/ar/admin");
  });
});
