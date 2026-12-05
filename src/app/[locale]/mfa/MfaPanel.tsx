"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, ShieldCheck } from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { SignOutButton } from "@/components/auth/SignOutButton";

type Mode = "enroll" | "challenge" | "done";
type Setup = { factorId: string; qr: string; secret: string };

/**
 * One setup per page, shared. AuthScreen draws its form twice (the phone tree
 * and the desktop tree, CSS shows one), so two panels mount: two enrolls would
 * make the second fail — or clear the first one's factor while it is on screen.
 * A failed attempt is forgotten, so the next mount tries again.
 */
let pendingSetup: Promise<Setup> | null = null;
function startSetup(): Promise<Setup> {
  pendingSetup ??= (async () => {
    const sb = getBrowserSupabase();
    const { data, error } = await sb.auth.mfa.listFactors();
    if (error) throw error;
    // An earlier setup left half-done (page closed before the first code) blocks a new one.
    for (const f of data?.all ?? []) {
      if (f.factor_type === "totp" && f.status === "unverified") await sb.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data: made, error: enrollError } = await sb.auth.mfa.enroll({
      factorType: "totp",
      issuer: "Mazed Immo",
      friendlyName: `Mazed Immo ${new Date().toISOString().slice(0, 16)}`,
    });
    if (enrollError || !made) throw enrollError ?? new Error("enroll");
    return { factorId: made.id, qr: made.totp.qr_code, secret: made.totp.secret };
  })();
  pendingSetup.catch(() => {
    pendingSetup = null;
  });
  return pendingSetup;
}

const input =
  "mt-1.5 h-14 w-full rounded-xl border border-border bg-surface px-4 text-center font-mono text-[24px] tracking-[0.4em] text-foreground placeholder:text-muted/50 transition focus:border-foreground focus:outline-none focus:ring-2 focus:ring-foreground/10";

/**
 * The console's second step in the browser (src/lib/admin/mfa.ts): Supabase
 * Auth's TOTP factor, straight from the session — no route of ours in between.
 *
 * - enroll: a fresh factor (an unfinished one is cleared first), its QR code
 *   and its key to type by hand, then the first code proves the phone has it.
 * - challenge: the code from the app.
 * - done: the session already has it; « Retirer » takes the app off unless
 *   the console requires it.
 * After a code the page reloads to `next`, so the server reads the new session.
 */
export function MfaPanel({ mode, required, next }: { mode: Mode; required: boolean; next: string }) {
  const t = useTranslations("mfa");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  // The panel is drawn twice (see startSetup): ids must differ.
  const errorId = useId();

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      if (mode === "enroll") {
        const made = await startSetup();
        setFactorId(made.factorId);
        setSetup(made);
        return;
      }
      const { data, error: listError } = await getBrowserSupabase().auth.mfa.listFactors();
      if (listError) return setError(t("errors.failed"));
      setFactorId(data?.totp?.[0]?.id ?? null);
    })().catch(() => setError(t("errors.failed")));
  }, [mode, t]);

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    const digits = code.replace(/\D/g, "");
    if (digits.length !== 6) return setError(t("errors.sixDigits"));
    if (!factorId) return setError(t("errors.failed"));
    setBusy(true);
    setError(null);
    const { error: verifyError } = await getBrowserSupabase().auth.mfa.challengeAndVerify({ factorId, code: digits });
    if (verifyError) {
      setBusy(false);
      setCode("");
      return setError(verifyError.code === "mfa_verification_failed" || verifyError.status === 422 ? t("errors.wrongCode") : t("errors.failed"));
    }
    window.location.assign(next);
  }

  async function remove() {
    if (!window.confirm(t("removeConfirm"))) return;
    setBusy(true);
    const sb = getBrowserSupabase();
    const { data } = await sb.auth.mfa.listFactors();
    for (const f of data?.all ?? []) await sb.auth.mfa.unenroll({ factorId: f.id });
    window.location.reload();
  }

  if (mode === "done") {
    return (
      <div className="space-y-4">
        <p className="mazed-tone-ok flex items-center gap-2 rounded-xl px-3 py-3 text-[13.5px]">
          <ShieldCheck className="size-5 shrink-0" strokeWidth={2} />
          {t("doneLine")}
        </p>
        <a href={next} className="mazed-btn-luxe tap-target flex h-12 w-full items-center justify-center rounded-full text-[14px]">
          {t("toConsole")}
        </a>
        {required ? (
          <p className="text-center text-[12px] text-muted">{t("requiredNote")}</p>
        ) : (
          <button type="button" onClick={remove} disabled={busy} className="mazed-btn-quiet tap-target flex h-11 w-full items-center justify-center rounded-full text-[13px] disabled:opacity-50">
            {t("remove")}
          </button>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={verify} className="space-y-4">
      {mode === "enroll" && (
        <ol className="space-y-3 text-[13.5px] leading-relaxed">
          <li>
            <b>1.</b> {t("steps.app")}
          </li>
          <li>
            <b>2.</b> {t("steps.scan")}
            <span className="mt-2 flex justify-center">
              {setup ? (
                // The QR code Supabase draws (an SVG data URL): nothing leaves the browser.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={setup.qr} alt={t("qrAlt")} width={184} height={184} className="rounded-xl bg-white p-2 ring-1 ring-border" />
              ) : (
                <span className="flex size-[184px] items-center justify-center rounded-xl bg-surface-2">
                  <Loader2 className="size-6 animate-spin text-muted" />
                </span>
              )}
            </span>
            {setup && (
              <span className="mt-2 block text-center text-[12px] text-muted">
                {t("steps.orType")}{" "}
                <code dir="ltr" className="select-all break-all rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[12px] text-foreground">
                  {setup.secret}
                </code>
              </span>
            )}
          </li>
          <li>
            <b>3.</b> {t("steps.code")}
          </li>
        </ol>
      )}

      <label className="block">
        <span className="mazed-eyebrow text-[10px]">{t("codeLabel")}</span>
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={6}
          dir="ltr"
          placeholder="000000"
          aria-invalid={!!error || undefined}
          aria-describedby={error ? errorId : undefined}
          autoFocus={mode === "challenge"}
          className={input}
        />
      </label>
      {error && (
        <p id={errorId} role="alert" className="mazed-tone-bad rounded-lg px-3 py-2 text-xs">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy || code.length !== 6 || !factorId}
        className="mazed-btn-luxe tap-target flex h-12 w-full items-center justify-center gap-2 rounded-full text-[14px] disabled:opacity-50"
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : null}
        {mode === "enroll" ? t("confirmSetup") : t("verify")}
      </button>
      <p className="text-center text-[12px] leading-relaxed text-muted">{mode === "enroll" ? (required ? t("requiredNote") : t("optionalNote")) : t("lostPhone")}</p>
      <SignOutButton label={t("signOut")} />
    </form>
  );
}
