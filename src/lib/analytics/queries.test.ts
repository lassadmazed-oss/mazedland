import { describe, it, expect, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { rpc } from "./queries";

type Answer = { data: unknown; error: { code?: string; message: string } | null };

function fakeAdmin(answers: Answer[]) {
  const call = vi.fn(async () => answers.shift() ?? { data: null, error: { message: "no more answers" } });
  return { admin: { rpc: call } as unknown as SupabaseClient, call };
}

const timeout = { code: "57014", message: "canceling statement due to statement timeout" };

describe("rpc", () => {
  it("asks once more after a statement timeout", async () => {
    const { admin, call } = fakeAdmin([{ data: null, error: timeout }, { data: { ok: 1 }, error: null }]);
    await expect(rpc(admin, "analytics_marketplace", { p_from: "a" })).resolves.toEqual({ ok: 1 });
    expect(call).toHaveBeenCalledTimes(2);
    expect(call).toHaveBeenLastCalledWith("analytics_marketplace", { p_from: "a" });
  });

  it("gives up after the second timeout", async () => {
    const { admin, call } = fakeAdmin([{ data: null, error: timeout }, { data: null, error: timeout }]);
    await expect(rpc(admin, "analytics_marketplace", {})).rejects.toThrow("analytics_marketplace: canceling statement due to statement timeout");
    expect(call).toHaveBeenCalledTimes(2);
  });

  it("does not ask again for any other error", async () => {
    const { admin, call } = fakeAdmin([{ data: null, error: { code: "42883", message: "function does not exist" } }]);
    await expect(rpc(admin, "analytics_kpis", {})).rejects.toThrow("analytics_kpis: function does not exist");
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("asks once when the first answer is good", async () => {
    const { admin, call } = fakeAdmin([{ data: [1, 2], error: null }]);
    await expect(rpc(admin, "analytics_series", {})).resolves.toEqual([1, 2]);
    expect(call).toHaveBeenCalledTimes(1);
  });
});
