import type { User } from "@supabase/supabase-js";
import type { getServerSupabase } from "@/lib/supabase/server";
import { getSettings } from "@/lib/settings/server";
import { hasVerifiedTotp, mfaVerdict, type MfaVerdict } from "./mfa";

type Supa = Awaited<ReturnType<typeof getServerSupabase>>;

/**
 * Where an admin stands with the second step (src/lib/admin/mfa.ts). `user` is
 * the one getUser() returned — the Auth server's copy, with its factors. The
 * level is read from the session's token (no extra round trip).
 */
export async function adminMfa(supabase: Supa, user: User): Promise<MfaVerdict> {
  const hasFactor = hasVerifiedTotp(user);
  const required = hasFactor ? false : (await getSettings()).admin_mfa_required;
  if (!hasFactor && !required) return "ok";
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  return mfaVerdict({ currentLevel: data?.currentLevel ?? null, hasFactor, required });
}
