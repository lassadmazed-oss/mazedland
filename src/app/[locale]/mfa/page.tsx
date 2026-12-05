import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { asAppLocale } from "@/lib/i18n";
import { getServerSupabase } from "@/lib/supabase/server";
import { getSettings } from "@/lib/settings/server";
import { hasVerifiedTotp, safeNext } from "@/lib/admin/mfa";
import { AuthScreen } from "@/components/auth/AuthScreen";
import { MfaPanel } from "./MfaPanel";

/**
 * The console's second step (src/lib/admin/mfa.ts): set up the authenticator
 * app, or type its code. Admins only — the console is the one place that asks
 * for it. The proxy, the console's layout and pages send here with `?next=`.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "mfa" });
  return { title: t("metaTitle"), robots: { index: false } };
}

export default async function MfaPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string }>;
}) {
  const { locale: raw } = await params;
  setRequestLocale(raw);
  const locale = asAppLocale(raw);
  const next = safeNext((await searchParams).next, locale);

  const supabase = await getServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect({ href: { pathname: "/login", query: { next: `/${locale}/mfa` } }, locale });
  const { data: profile } = await supabase.from("profiles").select("role, banned_at").eq("id", user!.id).maybeSingle();
  if (profile?.role !== "admin" || profile.banned_at) redirect({ href: "/account", locale });

  const hasFactor = hasVerifiedTotp(user);
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  const required = (await getSettings()).admin_mfa_required;
  const t = await getTranslations("mfa");
  const mode = !hasFactor ? "enroll" : aal?.currentLevel === "aal2" ? "done" : "challenge";

  return (
    <AuthScreen labelledBy="mfa-title" title={t(`title.${mode}`)} intro={t(`intro.${mode}`)}>
      <MfaPanel mode={mode} required={required} next={next} />
    </AuthScreen>
  );
}
