"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { AdminButton } from "@/components/admin/AdminButton";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { Confirm } from "@/components/admin/kit";
import { useToast } from "@/components/ui/Toast";
import { PhotoUploader, type UploadedPhoto } from "@/components/listing/PhotoUploader";
import { Ltr } from "@/components/ui/Ltr";
import { LtrNumbers } from "@/components/ui/LtrNumbers";
import { useSetting } from "@/components/settings/SettingsProvider";
import { formatDate } from "@/lib/utils";
import { annoncePhotoUrl } from "@/lib/imageUrl";
import type { PhotoCheckResult } from "@/lib/prospection/photoCheck.server";
import type { ProspectDraft } from "@/lib/prospection/model";
import {
  CHANNELS, confirmBlockers, looksLikeAgency, publishBlockers, type Channel, type LeadStatus,
} from "@/lib/prospection/model";
import type { Warnings } from "@/lib/prospection/server";
import { Check, CircleAlert, Copy, ExternalLink, MessageCircle, Phone, Search, Star, Trash2 } from "lucide-react";

export type WorkspaceEvent = { id: string; kind: string; channel: string | null; note: string | null; by: string | null; at: string };

type Lead = {
  id: string;
  status: LeadStatus;
  phone: string | null;
  name: string | null;
  url: string | null;
  sourceText: string;
  language: "ar" | "fr";
  isBroker: boolean;
  assignedTo: string | null;
  followUpAt: string | null;
  outcome: string | null;
  confirmationText: string | null;
  /** How the yes came (call, whatsapp…): a yes given by phone is followed by the written confirmation. */
  confirmationChannel: string | null;
  /** The written confirmation of a phone yes has been sent (an event on the lead). */
  confirmationSent: boolean;
  confirmedAt: string | null;
  confirmedBy: string | null;
  listingId: string | null;
  listingStatus: string | null;
  smsSentAt: string | null;
  smsError: string | null;
  createdAt: string;
};

type Notice = { tone: "ok" | "bad"; text: string };

const STATUS_TONE: Record<LeadStatus, "neutral" | "info" | "ok" | "warn" | "bad"> = {
  to_contact: "neutral", contacted: "info", confirmed: "ok", online: "ok", declined: "bad",
};

// Made for a thumb as much as for a mouse: 44 px tall controls, text that does not make a phone zoom in.
const card = "rounded-2xl bg-surface p-4 ring-1 ring-border";
const field = "mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-[15px] outline-none focus:border-[var(--gold)] disabled:opacity-60";
const label = "block text-[12.5px] font-bold text-muted";
const big = "!h-11 !px-5 !text-[14px] w-full sm:w-auto";
// Two classes that never fight over the background (one utility each): ink on a light tile, the page colour on the ink one.
const tileBase = "inline-flex h-12 items-center justify-center gap-2 rounded-xl px-3 text-[13.5px] font-bold transition";
const tile = `${tileBase} border border-border bg-surface text-foreground hover:border-[var(--gold-soft)]`;
const tilePrimary = `${tileBase} border border-[var(--gold)] bg-[var(--gold)] text-[var(--background)]`;

const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

type Step = 1 | 2 | 3 | 4;
const STEPS = ["draft", "write", "yes", "publish"] as const;

export function LeadWorkspace(props: {
  lead: Lead;
  draft: ProspectDraft;
  photos: UploadedPhoto[];
  events: WorkspaceEvent[];
  warnings: Warnings;
  ask: string;
  /** The message that writes down a yes given by phone (sent after the call, by WhatsApp or SMS). */
  confirmMsg: string;
  members: { id: string; name: string }[];
  /** Only the whole-console admin gives a lead to someone: a member works their own. */
  canAssign: boolean;
  /** The whole-console admin publishes past the owner's places; a member of the team does not (publishLead). */
  unlimited: boolean;
  /** `areaFor`: the deals for which the category requires an area (category_attributes). */
  categories: { slug: string; label: string; areaFor: ("sale" | "rent")[] }[];
  governorates: { value: string; label: string }[];
  minPhotos: number;
  contactsLeft: number;
  meId: string;
  /**
   * The assistant did not read this post (2026-11-26): « budget » when the day's AI
   * share was spent or the AI is off, « failed » otherwise; null when it read it,
   * or once the team has filled the draft.
   */
  assistantOut?: "budget" | "failed" | null;
}) {
  const { lead, draft, events, warnings, ask, members, categories, governorates, minPhotos } = props;
  const t = useTranslations("adminProspection");
  const locale = useLocale();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { toast } = useToast();

  // ── the draft, as typed ──
  const [phone, setPhone] = useState(lead.phone ?? "");
  const [name, setName] = useState(lead.name ?? "");
  const url = lead.url ?? "";
  const [broker, setBroker] = useState(lead.isBroker);
  const [deal, setDeal] = useState(draft.deal);
  const [category, setCategory] = useState(draft.categorySlug ?? "");
  const [governorate, setGovernorate] = useState(draft.governorate ?? "");
  const [delegation, setDelegation] = useState(draft.delegation ?? "");
  const [price, setPrice] = useState(draft.price != null ? String(draft.price) : "");
  // « السوم عند الطلب » chosen on purpose, when the site offers it for this deal (price_on_request_sale / _rent).
  const [onRequest, setOnRequest] = useState(draft.priceOnRequest === true);
  const onRequestSale = useSetting("price_on_request_sale");
  const onRequestRent = useSetting("price_on_request_rent");
  const onRequestAllowed = deal === "rent" ? onRequestRent : onRequestSale;
  const priceOnRequest = onRequest && onRequestAllowed;
  // « 1 » typed for « I don't know » put « 1 DT » on 39 annonces: under the console's floor it is « sur demande ».
  const minPrice = useSetting("prospect_price_min");
  const priceTooSmall = !priceOnRequest && price.trim() !== "" && Number.isFinite(Number(price)) && Number(price) < minPrice;
  const [area, setArea] = useState(draft.areaSqm != null ? String(draft.areaSqm) : "");
  // « 1 » typed for « I don't know » put « 1 m² » on annonces: under the console's floor nothing is saved.
  const minArea = useSetting("prospect_area_min");
  // « المساحة عند الطلب » (2026-12-07): no area said on purpose, and « Publier » lets the annonce through without one.
  const [areaAsked, setAreaAsked] = useState(draft.areaOnRequest === true);
  const areaOnRequestAllowed = useSetting("prospect_area_on_request");
  const areaOnRequest = areaAsked && areaOnRequestAllowed;
  const areaTooSmall = !areaOnRequest && area.trim() !== "" && Number.isFinite(Number(area)) && Number(area) < minArea;
  const [rooms, setRooms] = useState(draft.rooms != null ? String(draft.rooms) : "");
  const [bathrooms, setBathrooms] = useState(draft.bathrooms != null ? String(draft.bathrooms) : "");
  const [title, setTitle] = useState(draft.title ?? "");
  const [description, setDescription] = useState(draft.description ?? "");

  // ── the conversation ──
  // The team calls first (a WhatsApp is read hours later): « call » is what a lead starts with.
  const [channel, setChannel] = useState<Channel>("call");
  const [note, setNote] = useState("");
  const [followUp, setFollowUp] = useState(tomorrow());
  const [reply, setReply] = useState("");
  const [replyChannel, setReplyChannel] = useState<Channel | "">("call");
  const [armed, setArmed] = useState<string | null>(null);

  // ── photos ──
  const [photos, setPhotos] = useState<UploadedPhoto[]>(props.photos);
  const [pending, setPending] = useState(0);
  const [checkedNoPhone, setCheckedNoPhone] = useState(false);
  const [checkedNoMark, setCheckedNoMark] = useState(false);
  const [check, setCheck] = useState<PhotoCheckResult | null>(null);
  const editable = lead.status !== "online";
  const locked = lead.status === "online" || lead.status === "declined";

  // ── the four steps: where the lead stands decides where the member lands ──
  const [step, setStep] = useState<Step>(
    lead.status === "confirmed" || lead.status === "online" ? 4 : lead.status === "contacted" || lead.status === "declined" ? 2 : 1,
  );
  const draftReady = !!(category && governorate && title.trim());
  // An agency is invited to open an agence of its own: nothing is published for it, so no « oui » and no photos.
  // A lead that already said yes (or has its annonce) keeps the owner's four steps, whatever its old « broker » flag says.
  const agency = broker && !lead.listingId && lead.status !== "confirmed" && lead.status !== "online";
  const visible: Step[] = agency ? [1, 2] : [1, 2, 3, 4];
  const stepKey = (n: Step) => (n === 1 && agency ? "agency" : STEPS[n - 1]);
  const cur: Step = agency && step > 2 ? 2 : step;
  const done: Record<Step, boolean> = {
    1: agency ? !!phone : draftReady,
    2: lead.status === "contacted" || lead.status === "confirmed" || lead.status === "online",
    3: lead.status === "confirmed" || lead.status === "online",
    4: lead.status === "online",
  };
  const go = (s: Step) => {
    setStep(s);
    setNotice(null);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const call = async (path: string, method: string, body?: unknown) => {
    const res = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, json };
  };
  const base = `/api/admin/prospection/leads/${lead.id}`;

  async function run(key: string, fn: () => Promise<Notice | null>) {
    if (busy) return;
    setBusy(key);
    setNotice(null);
    try {
      const out = await fn();
      if (out) setNotice(out);
    } catch {
      setNotice({ tone: "bad", text: t("work.errors.failed") });
    } finally {
      setBusy(null);
    }
  }
  const errorText = (code: unknown) => (typeof code === "string" && t.has(`work.errors.${code}`) ? t(`work.errors.${code}`) : t("work.errors.failed"));

  const draftBody = () => {
    const n = (v: string) => (v.trim() === "" || !Number.isFinite(Number(v)) ? null : Number(v));
    return {
      deal, categorySlug: category || null, governorate: governorate || null, delegation: delegation.trim() || null,
      price: priceOnRequest || priceTooSmall ? null : n(price), priceOnRequest: priceOnRequest || priceTooSmall,
      areaSqm: areaOnRequest || areaTooSmall ? null : n(area), areaOnRequest, rooms: n(rooms), bathrooms: n(bathrooms),
      title: title.trim() || null, description: description.trim() || null,
    };
  };

  /** Saves the draft; with `then`, moves on once it is saved. */
  const save = (then?: Step) =>
    run("save", async () => {
      const r = await call(base, "PATCH", { action: "update", phone, name, url, is_broker: broker, draft: draftBody() });
      if (!r.ok) return { tone: "bad", text: errorText(r.json.error) };
      router.refresh();
      if (then) go(then);
      return then ? null : { tone: "ok", text: t("work.saved") };
    });

  const contacted = () =>
    run("contacted", async () => {
      // What was typed is saved first: the message and the number must be the ones written to.
      const s = await call(base, "PATCH", { action: "update", phone, name, url, is_broker: broker, draft: draftBody() });
      if (!s.ok) return { tone: "bad", text: errorText(s.json.error) };
      const r = await call(base, "PATCH", { action: "contacted", channel });
      if (!r.ok) return { tone: "bad", text: errorText(r.json.error) };
      router.refresh();
      return { tone: "ok", text: t("work.contactedDone", { n: Number(r.json.left ?? 0) }) };
    });

  const result = (kind: "no_answer" | "thinking" | "interested" | "refused" | "wrong_number") =>
    run(kind, async () => {
      if ((kind === "refused" || kind === "wrong_number") && armed !== kind) {
        setArmed(kind);
        return { tone: "bad", text: t("work.sureDnc") };
      }
      setArmed(null);
      const r = await call(base, "PATCH", { action: "result", kind, note, follow_up_at: kind === "no_answer" || kind === "thinking" || kind === "interested" ? followUp : null });
      if (!r.ok) return { tone: "bad", text: errorText(r.json.error) };
      setNote("");
      router.refresh();
      return { tone: "ok", text: t("work.recorded") };
    });

  const confirm = () =>
    run("confirm", async () => {
      const s = await call(base, "PATCH", { action: "update", phone, name, url, is_broker: broker, draft: draftBody() });
      if (!s.ok) return { tone: "bad", text: errorText(s.json.error) };
      const r = await call(`${base}/confirm`, "POST", { reply, channel: replyChannel || null });
      if (!r.ok) {
        const blockers = Array.isArray(r.json.blockers) ? (r.json.blockers as string[]) : [];
        return { tone: "bad", text: blockers.length ? blockers.map((b) => t(`work.confirmBlockers.${b}`)).join(" · ") : errorText(r.json.error) };
      }
      router.refresh();
      go(4);
      return { tone: "ok", text: t("work.confirmedDone") };
    });

  const publish = () =>
    run("publish", async () => {
      const r = await call(`${base}/publish`, "POST", { photosChecked: checkedNoPhone && checkedNoMark });
      if (!r.ok) {
        const blockers = Array.isArray(r.json.blockers) ? (r.json.blockers as string[]) : [];
        if (blockers.length) return { tone: "bad", text: blockers.map((b) => t(`work.publishBlockers.${b}`, { min: minPhotos })).join(" · ") };
        // The category's required answers, named: « la surface (ou « Surface sur demande ») », not « surface, pièces… ».
        const fields = r.json.error === "attribute_required" && Array.isArray(r.json.fields) ? (r.json.fields as string[]) : [];
        if (fields.length && fields.every((f) => t.has(`work.requiredField.${f}`))) {
          return { tone: "bad", text: `${t("work.missing")} ${fields.map((f) => t(`work.requiredField.${f}`)).join(" · ")}` };
        }
        return { tone: "bad", text: errorText(r.json.error) };
      }
      router.refresh();
      const sms = r.json.sms as { sent?: boolean; error?: string } | null;
      if (r.json.outcome === "pending_review") return { tone: "ok", text: t("work.publishedPending") };
      return { tone: "ok", text: sms?.sent ? t("work.publishedSms") : t("work.publishedNoSms", { error: sms?.error ?? "—" }) };
    });

  /** « Publier » held by a missing price or area: one tap says « عند الطلب » and saves it (owner, 2026-12-07). */
  const pass = (kind: "price" | "area") =>
    run(`pass-${kind}`, async () => {
      const d = draftBody();
      const next = kind === "price" ? { ...d, price: null, priceOnRequest: true } : { ...d, areaSqm: null, areaOnRequest: true };
      // The draft alone: after the yes, the number and the kind are locked anyway.
      const r = await call(base, "PATCH", { action: "update", draft: next });
      if (!r.ok) return { tone: "bad", text: errorText(r.json.error) };
      if (kind === "price") setOnRequest(true);
      else setAreaAsked(true);
      router.refresh();
      return { tone: "ok", text: t("work.saved") };
    });

  const resendSms = () =>
    run("sms", async () => {
      const r = await call(`${base}/sms`, "POST");
      router.refresh();
      return r.ok ? { tone: "ok", text: t("work.smsSent") } : { tone: "bad", text: errorText((r.json.sms as { error?: string } | undefined)?.error ?? r.json.error) };
    });

  const removeLead = () =>
    run("delete", async () => {
      const r = await call(base, "DELETE");
      if (!r.ok) {
        setConfirmDelete(false);
        return { tone: "bad", text: errorText(r.json.error) };
      }
      // Closed at once: a second click while the board loads would answer « not found ».
      setConfirmDelete(false);
      toast(t("work.deleted"), "success");
      router.push("/admin/prospection");
      return null;
    });

  const reopen = () =>
    run("reopen", async () => {
      const r = await call(base, "PATCH", { action: "reopen" });
      if (!r.ok) return { tone: "bad", text: errorText(r.json.error) };
      router.refresh();
      return null;
    });

  const addNote = () =>
    run("note", async () => {
      const r = await call(base, "PATCH", { action: "note", note });
      if (!r.ok) return { tone: "bad", text: errorText(r.json.error) };
      setNote("");
      router.refresh();
      return null;
    });

  const assign = (to: string) =>
    run("assign", async () => {
      const r = await call(base, "PATCH", { action: "update", assigned_to: to || null });
      if (!r.ok) return { tone: "bad", text: errorText(r.json.error) };
      router.refresh();
      return null;
    });

  // « Vérifier les photos »: what each photo shows, what a person would object to, which are already on the site.
  const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join("|") === [...b].sort().join("|");
  const checkNow = check && sameSet(check.photos.map((p) => p.path), photos.map((p) => p.path)) ? check : null;
  const runCheck = () =>
    run("check", async () => {
      const r = await call(`${base}/photo-check`, "POST");
      if (!r.ok) return { tone: "bad", text: errorText(r.json.error) };
      setCheck(r.json as unknown as PhotoCheckResult);
      return null;
    });
  const applyOrder = () => {
    if (checkNow) setPhotos(checkNow.order.map((path) => ({ path })));
  };

  // The gallery is saved as soon as every upload has landed.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    if (pending > 0 || lead.status !== "confirmed") return;
    const timer = window.setTimeout(() => {
      void call(`/api/admin/prospection/leads/${lead.id}/photos`, "PUT", { paths: photos.map((p) => p.path) });
    }, 400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photos, pending]);

  const draftNow = useMemo(
    () => ({
      ...draft, deal, categorySlug: category || null, governorate: governorate || null, title: title.trim() || null,
      price: priceOnRequest || priceTooSmall || price.trim() === "" ? null : Number(price), priceOnRequest: priceOnRequest || priceTooSmall,
      areaSqm: areaOnRequest || areaTooSmall || area.trim() === "" || !Number.isFinite(Number(area)) ? null : Number(area), areaOnRequest,
    }),
    [draft, deal, category, governorate, title, price, priceOnRequest, priceTooSmall, area, areaOnRequest, areaTooSmall],
  );
  const confirmHints = confirmBlockers({ status: lead.status, phone: phone ? phone : null, doNotContact: warnings.doNotContact, draft: draftNow, reply, channel: replyChannel || null });
  const publishHints = publishBlockers({
    status: lead.status, hasListing: !!lead.listingId, photoCount: photos.length, minPhotos, photosChecked: checkedNoPhone && checkedNoMark, draft: draftNow, onRequestAllowed,
    areaRequired: categories.find((c) => c.slug === category)?.areaFor.includes(deal) ?? false, areaOnRequestAllowed,
  });
  // The figures the owner did not give, each with its one-tap « عند الطلب » (the switch must be on).
  const canPass = {
    price: publishHints.includes("no_price") && onRequestAllowed,
    area: publishHints.includes("no_area") && areaOnRequestAllowed,
  };
  const waUrl = lead.phone ? `https://wa.me/${lead.phone.replace(/\D/g, "")}?text=${encodeURIComponent(ask)}` : null;
  const smsUrl = lead.phone ? `sms:${lead.phone}?body=${encodeURIComponent(ask)}` : null;
  const telUrl = lead.phone ? `tel:${lead.phone}` : null;

  // The owner's account already holds every place it may: the team is told from the first screen, not at « Publier ».
  // A member cannot put one more online; the whole-console admin can (publishLead), and is told so.
  const placesNote =
    warnings.full && lead.status !== "online" && lead.status !== "declined" && !agency ? (
      props.unlimited ? (
        <p className="rounded-xl bg-[var(--tone-warn-bg)] px-3 py-2.5 text-[13px] text-[var(--tone-warn)]">{t("work.warn.fullBoss", { used: warnings.full.used, limit: warnings.full.limit })}</p>
      ) : (
        <p role="alert" className="rounded-xl bg-[var(--tone-bad-bg)] px-3 py-2.5 text-[13px] font-bold text-[var(--tone-bad)]">{t("work.warn.full", { used: warnings.full.used, limit: warnings.full.limit })}</p>
      )
    ) : null;

  const confDigits = lead.phone ? lead.phone.replace(/\D/g, "") : "";
  const confWaUrl = confDigits ? `https://wa.me/${confDigits}?text=${encodeURIComponent(props.confirmMsg)}` : null;
  const confSmsUrl = lead.phone ? `sms:${lead.phone}?body=${encodeURIComponent(props.confirmMsg)}` : null;
  const showConfirmMsg = lead.status === "confirmed" && lead.confirmationChannel === "call" && !agency;

  const confirmationSent = (via: "whatsapp" | "sms") =>
    run(`conf-${via}`, async () => {
      const r = await call(base, "PATCH", { action: "confirmation_sent", channel: via });
      if (!r.ok) return { tone: "bad", text: errorText(r.json.error) };
      router.refresh();
      return { tone: "ok", text: t("work.confirmSentSaved") };
    });

  const copy = async (text: string = ask) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ tone: "ok", text: t("work.copied") });
    } catch {
      setNotice({ tone: "bad", text: t("work.errors.failed") });
    }
  };

  const panel = (n: Step) => (cur === n ? "space-y-4" : "hidden");
  const back = (to: Step) => (
    <AdminButton variant="quiet" size="md" onClick={() => go(to)}>{t("work.prev")}</AdminButton>
  );

  return (
    <div className="mx-auto mt-5 w-full max-w-2xl pb-10">
      {/* Said, not left to guess: an empty draft used to look like a slow assistant. */}
      {props.assistantOut ? (
        <p role="status" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-[13px] font-semibold leading-relaxed text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200">
          {t(props.assistantOut === "budget" ? "work.assistantBudget" : "work.assistantFailed")}
        </p>
      ) : null}
      {/* ── the four steps ── */}
      <nav aria-label={t("work.stepsLabel")} className="-mx-1 overflow-x-auto px-1 pb-1">
        <ol className="flex min-w-max gap-2">
          {visible.map((n) => {
            const key = stepKey(n);
            const current = cur === n;
            return (
              <li key={key}>
                <button
                  type="button"
                  aria-current={current ? "step" : undefined}
                  onClick={() => go(n)}
                  className={`flex h-11 items-center gap-2 rounded-full border px-3.5 text-[13px] font-bold transition ${
                    current
                      ? "border-[var(--gold)] bg-[var(--gold)] text-[var(--background)]"
                      : done[n]
                        ? "border-[var(--tone-ok-ring)] bg-[var(--tone-ok-bg)] text-[var(--tone-ok)]"
                        : "border-border bg-surface text-muted hover:border-[var(--gold-soft)]"
                  }`}
                >
                  <span className={`flex size-6 shrink-0 items-center justify-center rounded-full text-[12px] ${current ? "bg-[var(--background)] text-foreground" : "bg-surface-2"}`}>
                    {done[n] && !current ? <Check className="size-3.5" aria-hidden /> : n}
                  </span>
                  {/* On a phone only the current step keeps its name: the four fit without scrolling. */}
                  <span className={current ? "" : "hidden sm:inline"}>{t(`work.steps.${key}`)}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <StatusBadge tone={STATUS_TONE[lead.status]}>{t(`col.${lead.status}`)}</StatusBadge>
        {lead.status === "declined" ? <StatusBadge tone="bad">{lead.outcome ? t(`work.outcome.${lead.outcome}`) : t("col.declined")}</StatusBadge> : null}
        {broker ? <StatusBadge tone="info">{t("tag.broker")}</StatusBadge> : null}
        {lead.outcome === "interested" ? <StatusBadge tone="ok">{t("work.outcome.interested")}</StatusBadge> : null}
        {lead.url ? (
          <a href={lead.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[12.5px] font-bold text-muted underline">
            {t("work.openPost")} <ExternalLink className="size-3" />
          </a>
        ) : null}
      </div>
      <p className="mt-2 text-[13px] text-muted">{t(`work.stepHint.${agency && cur === 2 ? "writeAgency" : stepKey(cur)}`)}</p>

      {lead.status === "declined" ? (
        <div className={`${card} mt-3`}>
          <p className="text-[13px] text-muted">{t("work.declinedHint")}</p>
          <div className="mt-2"><AdminButton pending={busy === "reopen"} onClick={() => void reopen()}>{t("work.reopen")}</AdminButton></div>
        </div>
      ) : null}

      {notice ? (
        <p role="status" className={`mt-3 rounded-xl px-4 py-3 text-[13.5px] font-bold ${notice.tone === "ok" ? "bg-[var(--tone-ok-bg)] text-[var(--tone-ok)]" : "bg-[var(--tone-bad-bg)] text-[var(--tone-bad)]"}`}>
          {notice.text}
        </p>
      ) : null}

      <div className="mt-4">
        {/* ── 1 · the annonce, as the post describes it ── */}
        <div role="tabpanel" className={panel(1)}>
          {warnings.doNotContact ? <p role="alert" className="rounded-xl bg-[var(--tone-bad-bg)] px-3 py-2.5 text-[13px] font-bold text-[var(--tone-bad)]">{t("work.warn.dnc")}</p> : null}
          {warnings.member ? <p className="rounded-xl bg-[var(--tone-warn-bg)] px-3 py-2.5 text-[13px] text-[var(--tone-warn)]">{t("work.warn.member", { name: warnings.member.name ?? "—" })}</p> : null}
          {warnings.others > 0 ? (
            // The colleagues' work on the same number or post, for everyone to read (2026-12-02).
            <div role="alert" className="rounded-xl bg-[var(--tone-warn-bg)] px-3 py-2.5 text-[13px] text-[var(--tone-warn)]">
              <p className="font-bold">{t("work.warn.others", { n: warnings.others })}</p>
              <ul className="mt-1.5 grid gap-1">
                {warnings.otherLeads.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-semibold">{o.member ?? t("work.warn.someone")}</span>
                    <span>· {t.has(`col.${o.status}`) ? t(`col.${o.status}`) : o.status}</span>
                    {o.createdAt ? <span>· {formatDate(o.createdAt, locale, "medium")}</span> : null}
                    {o.listing?.reference ? <span>· <Ltr>{o.listing.reference}</Ltr></span> : null}
                    {o.listing?.status === "published" ? (
                      <a href={`/${locale}/annonces/${o.listing.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold underline-offset-2 hover:underline">
                        {t("work.warn.onSite")} <ExternalLink className="size-3" />
                      </a>
                    ) : null}
                  </li>
                ))}
              </ul>
              {lead.phone ? (
                <a href={`/${locale}/admin/telephone?n=${encodeURIComponent(lead.phone)}`} className="mt-1.5 inline-flex items-center gap-1 font-bold underline-offset-2 hover:underline">
                  <Phone className="size-3.5" /> {t("work.warn.byNumber")}
                </a>
              ) : null}
            </div>
          ) : null}
          {placesNote}
          {draft.questions.length > 0 && editable && !agency ? (
            <div className="rounded-2xl bg-surface-2 px-4 py-3 text-[13px]">
              <div className="font-bold">{t("work.questions")}</div>
              <ul className="mt-1 list-disc ps-5 text-muted">{draft.questions.map((q) => <li key={q}>{q}</li>)}</ul>
            </div>
          ) : null}

          <section className={card}>
            <h2 className="mb-3 text-[14px] font-extrabold">{t("work.whoTitle")}</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className={label}>{t("work.phone")}
                <input value={phone} onChange={(e) => setPhone(e.target.value)} dir="ltr" inputMode="tel" disabled={locked || !!lead.listingId} className={`${field} text-[17px] font-bold`} />
              </label>
              <label className={label}>{t("work.name")}
                <input value={name} onChange={(e) => setName(e.target.value)} disabled={locked} className={field} maxLength={120} />
              </label>
            </div>
            <fieldset className="mt-4" disabled={locked || !!lead.listingId}>
              <legend className="text-[12.5px] font-bold text-muted">{t("work.kind.label")}</legend>
              <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {([false, true] as const).map((isAgency) => (
                  <button
                    key={String(isAgency)}
                    type="button"
                    aria-pressed={broker === isAgency}
                    onClick={() => setBroker(isAgency)}
                    className={`flex h-12 items-center justify-center rounded-xl border px-3 text-[13.5px] font-bold transition disabled:opacity-60 ${
                      broker === isAgency
                        ? "border-[var(--gold)] bg-[var(--gold)] text-[var(--background)]"
                        : "border-border bg-surface text-foreground hover:border-[var(--gold-soft)]"
                    }`}
                  >
                    {t(isAgency ? "work.kind.agency" : "work.kind.owner")}
                  </button>
                ))}
              </div>
            </fieldset>
            <p className="mt-2 text-[12.5px] text-muted">{t(broker ? "work.kind.agencyHint" : "work.kind.ownerHint")}</p>
            {!broker && looksLikeAgency(lead.sourceText) ? <p className="mt-2 rounded-xl bg-[var(--tone-warn-bg)] px-3 py-2 text-[12.5px] text-[var(--tone-warn)]">{t("work.kind.guess")}</p> : null}
            {props.canAssign ? (
              <label className={`${label} mt-3`}>{t("work.assignedTo")}
                <select value={lead.assignedTo ?? ""} onChange={(e) => void assign(e.target.value)} className={field}>
                  <option value="">{t("unassigned")}</option>
                  {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
            ) : null}
          </section>

          {!agency ? (
          <section className={card}>
            <h2 className="mb-3 text-[14px] font-extrabold">{t("work.draft")}</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className={label}>{t("work.deal")}
                <select value={deal} onChange={(e) => setDeal(e.target.value as "sale" | "rent")} disabled={locked} className={field}>
                  <option value="sale">{t("work.sale")}</option>
                  <option value="rent">{t("work.rent")}</option>
                </select>
              </label>
              <label className={label}>{t("work.category")}
                <select value={category} onChange={(e) => setCategory(e.target.value)} disabled={locked} className={field}>
                  <option value="">—</option>
                  {categories.map((c) => <option key={c.slug} value={c.slug}>{c.label}</option>)}
                </select>
              </label>
              <label className={label}>{t("work.governorate")}
                <select value={governorate} onChange={(e) => setGovernorate(e.target.value)} disabled={locked} className={field}>
                  <option value="">—</option>
                  {governorates.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
                </select>
              </label>
              <div>
                <span className={label}>{t("work.price")}</span>
                {onRequestAllowed && (
                  <OnRequestSwitch
                    label={t("work.price")}
                    asked={priceOnRequest}
                    onChange={setOnRequest}
                    disabled={locked}
                    words={[t("work.priceMode.amount"), t("work.priceMode.onRequest")]}
                  />
                )}
                {priceOnRequest ? (
                  <p className="mt-1.5 text-[12px] text-muted">{t("work.priceOnRequestNote")}</p>
                ) : (
                  <label className="block">
                    <span className="sr-only">{t("work.price")}</span>
                    <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" dir="ltr" disabled={locked} className={field} aria-invalid={priceTooSmall || undefined} />
                    {priceTooSmall ? (
                      <span className="mt-1 flex items-start gap-1 text-[12px] font-normal text-[var(--tone-bad)]">
                        <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                        {t("work.priceTooSmall", { min: minPrice })}
                      </span>
                    ) : null}
                  </label>
                )}
              </div>
              <div>
                <span className={label}>{t("work.area")}</span>
                {areaOnRequestAllowed && (
                  <OnRequestSwitch
                    label={t("work.area")}
                    asked={areaOnRequest}
                    onChange={setAreaAsked}
                    disabled={locked}
                    words={[t("work.areaMode.amount"), t("work.areaMode.onRequest")]}
                  />
                )}
                {areaOnRequest ? (
                  <p className="mt-1.5 text-[12px] text-muted">{t("work.areaOnRequestNote")}</p>
                ) : (
                  <label className="block">
                    <span className="sr-only">{t("work.area")}</span>
                    <input value={area} onChange={(e) => setArea(e.target.value)} inputMode="decimal" dir="ltr" disabled={locked} className={field} aria-invalid={areaTooSmall || undefined} />
                    {areaTooSmall ? (
                      <span className="mt-1 flex items-start gap-1 text-[12px] font-normal text-[var(--tone-bad)]">
                        <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                        {t("work.areaTooSmall", { min: minArea })}
                      </span>
                    ) : null}
                  </label>
                )}
              </div>
            </div>
            <label className={`${label} mt-3`}>{t("work.titleField")}
              <input value={title} onChange={(e) => setTitle(e.target.value)} disabled={locked} className={field} maxLength={140} />
            </label>

            <details className="mt-3 rounded-xl bg-surface-2 px-3 py-2">
              <summary className="cursor-pointer text-[13px] font-bold">{t("work.moreDetails")}</summary>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className={label}>{t("work.delegation")}
                  <input value={delegation} onChange={(e) => setDelegation(e.target.value)} disabled={locked} className={field} maxLength={80} />
                </label>
                <label className={label}>{t("work.rooms")}
                  <input value={rooms} onChange={(e) => setRooms(e.target.value)} inputMode="numeric" dir="ltr" disabled={locked} className={field} />
                </label>
                <label className={label}>{t("work.bathrooms")}
                  <input value={bathrooms} onChange={(e) => setBathrooms(e.target.value)} inputMode="numeric" dir="ltr" disabled={locked} className={field} />
                </label>
              </div>
              <label className={`${label} mt-3`}>{t("work.description")}
                <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={5} disabled={locked} className={field} maxLength={4000} />
              </label>
            </details>
          </section>
          ) : null}

          <details className={card}>
            <summary className="cursor-pointer text-[14px] font-extrabold">{t("work.sourceText")}</summary>
            <p dir="auto" className="mt-3 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-muted"><LtrNumbers text={lead.sourceText} /></p>
          </details>

          <div className="flex flex-col gap-2 sm:flex-row">
            {editable ? <AdminButton variant="primary" size="md" className={big} pending={busy === "save"} onClick={() => void save(2)}>{t("work.saveNext")}</AdminButton> : <AdminButton variant="primary" size="md" className={big} onClick={() => go(2)}>{t("work.next")}</AdminButton>}
            {editable ? <AdminButton variant="default" size="md" className={big} pending={busy === "save"} onClick={() => void save()}>{t("work.save")}</AdminButton> : null}
          </div>
        </div>

        {/* ── 2 · write to the owner, and what he answers ── */}
        <div role="tabpanel" className={panel(2)}>
          <section className={card}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[14px] font-extrabold">{t(agency ? "work.contactTitleAgency" : "work.contactTitle")}</h2>
              {lead.phone ? <Ltr className="text-[15px] font-bold">{lead.phone}</Ltr> : null}
            </div>
            <p className="mt-1 text-[12.5px] text-muted">{t(agency ? "work.contactHintAgency" : "work.contactHint")}</p>
            {!agency && telUrl ? (
              <a href={telUrl} className={`${tilePrimary} mt-3 w-full`}><Phone className="size-4" /> {t("work.callFirst")}</a>
            ) : null}
            {!agency ? <p className="mt-4 text-[12.5px] font-bold text-muted">{t("work.noAnswerMsg")}</p> : null}
            <textarea readOnly value={ask} rows={7} className={`${field} mt-3`} />
            <div className="mt-3 grid grid-cols-2 gap-2">
              {waUrl ? (
                <a href={waUrl} target="_blank" rel="noopener noreferrer" className={`${agency ? tilePrimary : tile} col-span-2`}>
                  <MessageCircle className="size-4" /> {t("work.openWhatsapp")}
                </a>
              ) : null}
              {smsUrl ? <a href={smsUrl} className={tile}>{t("work.openSms")}</a> : null}
              {agency && telUrl ? <a href={telUrl} className={tile}><Phone className="size-4" /> {t("work.call")}</a> : null}
              <button type="button" onClick={() => void copy()} className={`${tile} ${agency && waUrl ? "col-span-2" : ""}`}><Copy className="size-4" /> {t("work.copy")}</button>
            </div>
            {!lead.phone ? <p className="mt-2 text-[12.5px] font-bold text-[var(--tone-bad)]">{t("work.noPhone")}</p> : null}

            <div className="mt-4 border-t border-border pt-4">
              <label className={label}>{t("work.channel.label")}
                <select value={channel} onChange={(e) => setChannel(e.target.value as Channel)} className={field}>
                  {CHANNELS.map((c) => <option key={c} value={c}>{t(`work.channel.${c}`)}</option>)}
                </select>
              </label>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <AdminButton variant="primary" size="md" className={big} pending={busy === "contacted"} disabled={!lead.phone || warnings.doNotContact || props.contactsLeft === 0 || !editable} disabledReason={props.contactsLeft === 0 ? t("work.errors.daily_cap") : undefined} onClick={() => void contacted()}>
                  {t("work.markContacted")}
                </AdminButton>
                <span className="text-[12px] text-muted">{t("work.contactsLeft", { n: props.contactsLeft })}</span>
              </div>
            </div>
          </section>

          {editable && lead.status !== "confirmed" ? (
            <section className={card}>
              <h2 className="mb-2 text-[14px] font-extrabold">{t("work.resultTitle")}</h2>
              <label className={label}>{t("work.note")}
                <input value={note} onChange={(e) => setNote(e.target.value)} className={field} maxLength={300} />
              </label>
              <label className={`${label} mt-3`}>{t("work.followUp")}
                <input type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} dir="ltr" className={field} />
              </label>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {(agency ? (["no_answer", "thinking", "interested"] as const) : (["no_answer", "thinking"] as const)).map((k) => (
                  <AdminButton key={k} size="md" className="!h-11 !text-[13.5px]" pending={busy === k} onClick={() => void result(k)}>{t(`work.outcome.${k}`)}</AdminButton>
                ))}
                {(["refused", "wrong_number"] as const).map((k) => (
                  <AdminButton key={k} variant="danger" size="md" className="!h-11 !text-[13.5px]" pending={busy === k} onClick={() => void result(k)}>
                    {armed === k ? t("work.sureAgain") : t(`work.outcome.${k}`)}
                  </AdminButton>
                ))}
              </div>
            </section>
          ) : null}

          <div className="flex flex-col gap-2 sm:flex-row sm:justify-between">
            {back(1)}
            {!agency ? <AdminButton variant="default" size="md" className={big} onClick={() => go(3)}>{t("work.nextYes")}</AdminButton> : null}
          </div>
        </div>

        {/* ── 3 · he said yes ── */}
        <div role="tabpanel" className={panel(3)}>
          <section className={card}>
            <h2 className="mb-1 text-[14px] font-extrabold">{t("work.yesTitle")}</h2>
            {lead.status === "confirmed" || lead.status === "online" ? (
              <>
                <p className="text-[13px] font-bold text-[var(--tone-ok)]">{t("work.doneYes")}</p>
                {lead.confirmationText ? (
                  <blockquote className="mt-3 rounded-xl bg-surface-2 px-3 py-2.5 text-[13px] text-muted">
                    <div className="mb-1 text-[11px] font-bold uppercase tracking-[0.1em]">{t("work.proof", { by: lead.confirmedBy ?? "—" })}</div>
                    {lead.confirmationText}
                  </blockquote>
                ) : null}
              </>
            ) : (
              <>
                <p className="text-[12.5px] text-muted">{t("work.yesHint")}</p>
                <label className={`${label} mt-3`}>{t("work.reply")}
                  <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={4} className={field} maxLength={2000} />
                </label>
                <label className={`${label} mt-3`}>{t("work.channel.label")}
                  <select value={replyChannel} onChange={(e) => setReplyChannel(e.target.value as Channel | "")} className={field}>
                    {CHANNELS.map((c) => <option key={c} value={c}>{t(`work.channel.${c}`)}</option>)}
                  </select>
                </label>
                {confirmHints.length > 0 && (reply.trim() || category) ? (
                  <p className="mt-2 text-[12.5px] text-muted">{t("work.missing")} {confirmHints.map((b) => t(`work.confirmBlockers.${b}`)).join(" · ")}</p>
                ) : null}
                <div className="mt-4">
                  <AdminButton variant="primary" size="md" className={big} pending={busy === "confirm"} onClick={() => void confirm()} icon={<Check className="size-4" />}>
                    {t("work.yesButton")}
                  </AdminButton>
                </div>
              </>
            )}
          </section>
          <div className="flex">{back(2)}</div>
        </div>

        {/* ── 4 · photos, then online ── */}
        <div role="tabpanel" className={panel(4)}>
          {lead.status === "to_contact" || lead.status === "contacted" || lead.status === "declined" ? (
            <section className={card}>
              <h2 className="mb-1 text-[14px] font-extrabold">{t("work.photosTitle")}</h2>
              <p className="text-[13px] text-muted">{t("work.lockedPublish")}</p>
              {lead.status !== "declined" ? <div className="mt-3"><AdminButton variant="primary" size="md" className={big} onClick={() => go(3)}>{t("work.goYes")}</AdminButton></div> : null}
            </section>
          ) : null}

          {showConfirmMsg ? (
            <section className={card}>
              <h2 className="mb-1 text-[14px] font-extrabold">{t("work.confirmMsgTitle")}</h2>
              <p className="text-[12.5px] text-muted">{t("work.confirmMsgHint")}</p>
              {lead.confirmationSent ? <p className="mt-2 rounded-xl bg-[var(--tone-ok-bg)] px-3 py-2 text-[13px] font-bold text-[var(--tone-ok)]">{t("work.confirmSentDone")}</p> : null}
              <textarea readOnly value={props.confirmMsg} rows={9} className={`${field} mt-3`} />
              <div className="mt-3 grid grid-cols-2 gap-2">
                {confWaUrl ? (
                  <a href={confWaUrl} target="_blank" rel="noopener noreferrer" className={`${tilePrimary} col-span-2`}>
                    <MessageCircle className="size-4" /> {t("work.openWhatsapp")}
                  </a>
                ) : null}
                {confSmsUrl ? <a href={confSmsUrl} className={tile}>{t("work.openSms")}</a> : null}
                <button type="button" onClick={() => void copy(props.confirmMsg)} className={tile}><Copy className="size-4" /> {t("work.copy")}</button>
              </div>
              <p className="mt-2 text-[12.5px] text-muted">{t("work.noWhatsappHint")}</p>
              <div className="mt-3 border-t border-border pt-3">
                <div className="text-[12.5px] font-bold text-muted">{t("work.confirmSentLabel")}</div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <AdminButton size="md" className="!h-11 !text-[13.5px]" pending={busy === "conf-whatsapp"} onClick={() => void confirmationSent("whatsapp")}>{t("work.channel.whatsapp")}</AdminButton>
                  <AdminButton size="md" className="!h-11 !text-[13.5px]" pending={busy === "conf-sms"} onClick={() => void confirmationSent("sms")}>{t("work.channel.sms")}</AdminButton>
                </div>
              </div>
            </section>
          ) : null}

          {lead.status === "confirmed" ? (
            <section className={card}>
              <h2 className="mb-1 text-[14px] font-extrabold">{t("work.photosTitle")}</h2>
              <p className="text-[12.5px] text-muted">{t("work.photosHint", { min: minPhotos })}</p>
              {placesNote ? <div className="mt-3">{placesNote}</div> : null}
              {lead.confirmationText ? (
                <blockquote className="mt-3 rounded-xl bg-surface-2 px-3 py-2.5 text-[13px] text-muted">
                  <div className="mb-1 text-[11px] font-bold uppercase tracking-[0.1em]">{t("work.proof", { by: lead.confirmedBy ?? "—" })}</div>
                  {lead.confirmationText}
                </blockquote>
              ) : null}
              {lead.listingStatus === "pending_review" ? (
                <p className="mt-3 rounded-xl bg-[var(--tone-warn-bg)] px-3 py-2.5 text-[13px] text-[var(--tone-warn)]">{t("work.waitingReview")}</p>
              ) : (
                <>
                  <div className="mt-3">
                    <PhotoUploader photos={photos} onChange={setPhotos} onPendingChange={setPending} mintUrl={`${base}/photo-url`} />
                  </div>
                  <p className={`mt-2 text-[13px] font-bold ${photos.length >= Math.max(1, minPhotos) ? "text-[var(--tone-ok)]" : "text-[var(--tone-bad)]"}`}>
                    {t("work.photosCount", { n: photos.length, min: minPhotos })}
                  </p>

                  <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <AdminButton icon={<Search className="size-4" />} size="md" className="!h-11 !text-[13.5px] w-full sm:w-auto" pending={busy === "check"} pendingLabel={t("work.check.running")} disabled={photos.length === 0 || pending > 0} disabledReason={pending > 0 ? t("work.uploading") : t("work.check.needPhotos")} onClick={() => void runCheck()}>
                      {t("work.check.button")}
                    </AdminButton>
                    {checkNow?.cover ? (
                      <AdminButton icon={<Star className="size-4" />} size="md" className="!h-11 !text-[13.5px] w-full sm:w-auto" onClick={applyOrder}>{t("work.check.applyOrder")}</AdminButton>
                    ) : null}
                  </div>
                  {checkNow ? (
                    <div className="mt-3">
                      <p className={`text-[13px] font-bold ${checkNow.photos.some((p) => p.flags.length > 0) ? "text-[var(--tone-warn)]" : "text-[var(--tone-ok)]"}`}>
                        {checkNow.photos.some((p) => p.flags.length > 0) ? t("work.check.summary", { n: checkNow.photos.filter((p) => p.flags.length > 0).length }) : t("work.check.clean")}
                      </p>
                      {!checkNow.ai ? <p className="mt-1 text-[12.5px] text-muted">{t("work.check.aiOff")}</p> : null}
                      <ul className="mt-2 space-y-2">
                        {checkNow.photos.map((p, i) => (
                          <li key={p.path} className="flex gap-3 rounded-xl bg-surface-2 p-2">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={annoncePhotoUrl(p.path, 384)} alt="" className="size-16 shrink-0 rounded-lg object-cover" />
                            <div className="min-w-0 text-[13px]">
                              <div className="font-bold">
                                {t("work.check.photoN", { n: i + 1 })}
                                {p.finding ? <span className="ms-1 font-normal text-muted">· {t(`work.check.kind.${p.finding.kind}`)} · {t("work.check.quality", { n: p.finding.quality })}</span> : null}
                                {checkNow.cover === p.path ? <span className="ms-1 text-[var(--tone-ok)]">· {t("work.check.bestCover")}</span> : null}
                              </div>
                              {p.flags.length === 0 ? (
                                <div className="text-[var(--tone-ok)]">{p.finding ? t("work.check.nothing") : t("work.check.notRead")}</div>
                              ) : (
                                <ul className="mt-0.5 space-y-0.5">
                                  {p.flags.map((flag) => (
                                    <li key={flag} className="flex items-start gap-1 text-[var(--tone-bad)]">
                                      <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                                      <span className="min-w-0 break-words">
                                        {flag === "overlay" ? t("work.check.flag.overlay", { text: p.finding?.overlayText ?? "" }) : null}
                                        {flag === "duplicate" ? t("work.check.flag.duplicate") : null}
                                        {flag !== "overlay" && flag !== "duplicate" ? t(`work.check.flag.${flag}`) : null}
                                        {flag === "duplicate"
                                          ? p.duplicates.map((d) => (
                                              <a key={d.listingId} href={`/${locale}/annonces/${d.listingId}`} target="_blank" rel="noopener noreferrer" className="ms-1 font-bold underline">« {d.title} »</a>
                                            ))
                                          : null}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  <div className="mt-4 space-y-2 text-[13.5px]">
                    <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 size-4" checked={checkedNoPhone} onChange={(e) => setCheckedNoPhone(e.target.checked)} />{t("work.checkNoPhone")}</label>
                    <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 size-4" checked={checkedNoMark} onChange={(e) => setCheckedNoMark(e.target.checked)} />{t("work.checkNoMark")}</label>
                  </div>
                  {publishHints.length > 0 && photos.length > 0 ? (
                    <p className="mt-2 text-[12.5px] text-muted">{t("work.missing")} {publishHints.map((b) => t(`work.publishBlockers.${b}`, { min: minPhotos })).join(" · ")}</p>
                  ) : null}
                  {canPass.price || canPass.area ? (
                    // The owner gave no price or no area: the annonce passes « عند الطلب » in one tap, nothing typed in (2026-12-07).
                    <div className="mt-3 rounded-xl bg-surface-2 p-3">
                      <p className="text-[12.5px] font-bold">{t("work.passTitle")}</p>
                      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {canPass.price ? (
                          <AdminButton variant="default" size="md" pending={busy === "pass-price"} onClick={() => void pass("price")}>
                            {t("work.passPrice")}
                          </AdminButton>
                        ) : null}
                        {canPass.area ? (
                          <AdminButton variant="default" size="md" pending={busy === "pass-area"} onClick={() => void pass("area")}>
                            {t("work.passArea")}
                          </AdminButton>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                  <div className="mt-4">
                    <AdminButton variant="primary" size="md" className={big} pending={busy === "publish"} disabled={pending > 0} disabledReason={t("work.uploading")} onClick={() => void publish()}>
                      {t("work.publish")}
                    </AdminButton>
                  </div>
                </>
              )}
            </section>
          ) : null}

          {lead.status === "online" ? (
            <section className={card}>
              <h2 className="mb-2 text-[14px] font-extrabold">{t("work.onlineTitle")}</h2>
              {lead.listingId ? (
                <a href={`/${locale}/annonces/${lead.listingId}`} target="_blank" rel="noopener noreferrer" className={`${tile} w-full`}>
                  {t("work.openListing")} <ExternalLink className="size-3.5" />
                </a>
              ) : null}
              <p className="mt-3 text-[13px] text-muted">
                {lead.smsSentAt ? t("work.smsSentAt", { at: formatDate(lead.smsSentAt, locale, "dateTime") }) : lead.smsError ? t("work.smsFailed", { error: lead.smsError }) : t("work.smsNotYet")}
              </p>
              <div className="mt-2">
                <AdminButton size="md" className={big} pending={busy === "sms"} onClick={() => void resendSms()}>{lead.smsSentAt ? t("work.smsAgain") : t("work.smsSend")}</AdminButton>
              </div>
            </section>
          ) : null}

          <div className="flex">{back(3)}</div>
        </div>
      </div>

      {/* ── what was done on this lead ── */}
      <details className={`${card} mt-5`}>
        <summary className="cursor-pointer text-[14px] font-extrabold">{t("work.historyCount", { n: events.length })}</summary>
        <div className="mt-3 flex gap-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("work.addNote")} className={`${field} mt-0`} maxLength={300} />
          <AdminButton size="md" className="!h-11" pending={busy === "note"} disabled={!note.trim()} onClick={() => void addNote()}>{t("work.add")}</AdminButton>
        </div>
        <ul className="mt-3 divide-y divide-border text-[13px]">
          {events.map((e) => (
            <li key={e.id} className="py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold">
                  {t(`work.event.${e.kind}`)}
                  {e.channel ? <span className="ms-1 font-normal text-muted">· {t(`work.channel.${e.channel}`)}</span> : null}
                </span>
                <span className="mazed-tabular text-[11px] text-muted">{formatDate(e.at, locale, "dateTime")}{e.by ? ` · ${e.by}` : ""}</span>
              </div>
              {e.note ? <div className="mt-0.5 break-words text-muted"><Ltr>{e.note}</Ltr></div> : null}
            </li>
          ))}
        </ul>
      </details>

      {/* ── « فسخ » (the owner, 2026-12-24): a lead that will go no further leaves the board ── */}
      {lead.status !== "online" ? (
        <div className="mt-5 flex justify-end">
          <AdminButton variant="danger" size="md" icon={<Trash2 className="size-4" />} onClick={() => setConfirmDelete(true)}>
            {t("work.delete")}
          </AdminButton>
        </div>
      ) : null}
      <Confirm
        open={confirmDelete}
        title={t("work.deleteTitle")}
        body={
          <>
            {t("work.deleteBody")}
            {/* Confirm puts the body in a <p>: a line break, not a second paragraph. */}
            {lead.listingId ? <><br /><br />{t("work.deleteBodyYes")}</> : null}
          </>
        }
        confirmLabel={t("work.delete")}
        pending={busy === "delete"}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void removeLead()}
      />
    </div>
  );
}

/** « Prix connu | Prix sur demande », « Surface connue | Surface sur demande »: two pressed-or-not buttons. */
function OnRequestSwitch(p: { label: string; asked: boolean; onChange: (asked: boolean) => void; disabled: boolean; words: [amount: string, onRequest: string] }) {
  return (
    <div className="mt-1 grid grid-cols-2 gap-2" role="group" aria-label={p.label}>
      {([false, true] as const).map((asked) => (
        <button
          key={String(asked)}
          type="button"
          aria-pressed={p.asked === asked}
          onClick={() => p.onChange(asked)}
          disabled={p.disabled}
          className={`flex h-10 items-center justify-center rounded-xl border px-2 text-[13px] font-bold transition disabled:opacity-60 ${
            p.asked === asked
              ? "border-[var(--gold)] bg-[var(--gold)] text-[var(--background)]"
              : "border-border bg-surface text-foreground hover:border-[var(--gold-soft)]"
          }`}
        >
          {p.words[asked ? 1 : 0]}
        </button>
      ))}
    </div>
  );
}
