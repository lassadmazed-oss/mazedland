import { describe, expect, it } from "vitest";
import { hasTeamMark, TEAM_COOKIE, teamCookieOptions } from "./team";

describe("the team's mark", () => {
  it("is found among other cookies, and only with its value", () => {
    expect(hasTeamMark(`NEXT_LOCALE=fr; ${TEAM_COOKIE}=1; sb-x-auth-token=abc`)).toBe(true);
    expect(hasTeamMark(`${TEAM_COOKIE}=1`)).toBe(true);
    expect(hasTeamMark(`${TEAM_COOKIE}=0`)).toBe(false);
    expect(hasTeamMark(`x${TEAM_COOKIE}=1`)).toBe(false);
    expect(hasTeamMark("")).toBe(false);
    expect(hasTeamMark(null)).toBe(false);
  });

  it("lasts a year, is read by the page, and travels only over https in production", () => {
    const o = teamCookieOptions(true);
    expect(o.maxAge).toBe(365 * 86_400);
    expect(o.httpOnly).toBe(false);
    expect(o.secure).toBe(true);
    expect(o.path).toBe("/");
    expect(teamCookieOptions(false).secure).toBe(false);
  });
});
