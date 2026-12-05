import { NextRequest, NextResponse } from "next/server";
import { jsonObject } from "@/lib/http/body";
import { getServiceSupabase } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/admin/guard";
import { logAction } from "@/lib/activity";
import { fail } from "@/lib/http/errors";
import { audit } from "@/lib/admin/audit";

/**
 * DELETE { userId } — a member lost the phone with their authenticator app
 * (src/lib/admin/mfa.ts): their factors are removed, and at their next visit
 * they link a new app (when the console requires it) or enter with the
 * password. A full admin's act from « Équipe », in the audit trail. Not on
 * oneself: /mfa does that, with the code.
 */
export async function DELETE(req: NextRequest) {
  const gate = await requireAdmin(req, "equipe");
  if (gate instanceof NextResponse) return gate;
  const admin = getServiceSupabase();
  if (!admin) return fail("server_misconfigured", 500);
  const body = (await jsonObject(req)) as { userId?: unknown };
  const userId = typeof body.userId === "string" ? body.userId : "";
  if (!userId) return NextResponse.json({ error: "invalid" }, { status: 400 });
  if (userId === gate.user.id) return NextResponse.json({ error: "self" }, { status: 400 });

  const { data: profile } = await admin.from("profiles").select("id, role").eq("id", userId).maybeSingle();
  if (!profile || profile.role !== "admin") return NextResponse.json({ error: "not_found" }, { status: 404 });

  const { data: listed, error: listError } = await admin.auth.admin.mfa.listFactors({ userId });
  if (listError) return fail("mfa_list_failed", 500, listError);
  const factors = listed?.factors ?? [];
  for (const f of factors) {
    const { error } = await admin.auth.admin.mfa.deleteFactor({ userId, id: f.id });
    if (error) return fail("mfa_reset_failed", 500, error);
  }

  logAction(req, gate.user, "admin.team.mfa_reset", { id: userId, factors: factors.length });
  await audit(admin, gate.user.id, {
    action: "team.mfa_reset", targetType: "profile", targetId: userId,
    before: { factors: factors.map((f) => f.factor_type) },
    after: { factors: [] },
  });
  return NextResponse.json({ ok: true, removed: factors.length });
}
