/**
 * Prospection (0218) — the owners the team brings to Mazed Immo. Pure: the
 * console's screens, its API routes and the tests read the same rules.
 *
 * A lead is one Facebook post found by a member of the team. It goes through
 * four steps, and only the owner's yes opens the last one:
 *
 *   to_contact → contacted → confirmed → online      (or declined, at any step)
 *
 *   • to_contact  the post was pasted, the assistant read a draft from it;
 *   • contacted   someone wrote to the owner (WhatsApp, SMS, a call…);
 *   • confirmed   the owner said yes, in words the team kept: from then there
 *                 is an account on their number and a draft annonce in it;
 *   • online      the photos are in, the annonce went through the usual
 *                 moderation, and the owner was told by SMS.
 *
 * Nothing is published before the yes, and nothing here invents a fact: the
 * draft only holds what the post said.
 */
import type { AdminScopes } from "@/lib/admin/sections";
import type { ListingDraft } from "@/lib/ai/listing";
import type { ListingBody } from "@/lib/listings/input";
import { latinDigits } from "@/lib/moderation/rules";
import { categoryAllowsDeal } from "@/lib/listings/deal";
import { BUILDING_SLUG } from "@/lib/listings/units";

/**
 * Whose leads a console member may open. The whole-console admin (the owner)
 * sees the whole team's work; a member given « Prospection » sees only what is
 * assigned to them — never what a colleague pasted, wrote or confirmed. A lead
 * nobody holds is the owner's to give out.
 */
export function mayWorkLead(scopes: AdminScopes, userId: string, lead: { assigned_to: string | null }): boolean {
  return scopes === null || lead.assigned_to === userId;
}

export const LEAD_STATUSES = ["to_contact", "contacted", "confirmed", "online", "declined"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const CHANNELS = ["whatsapp", "sms", "call", "messenger", "other"] as const;
export type Channel = (typeof CHANNELS)[number];

/** Where a lead stands while it is not a yes. */
// « interested »: an agency that wants to hear more (an owner says yes through the yes step).
export const OUTCOMES = ["no_answer", "thinking", "interested", "refused", "wrong_number"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const EVENT_KINDS = [
  "created", "contacted", "no_answer", "thinking", "interested", "refused", "wrong_number",
  "confirmed", "published", "sms", "note", "assigned", "broker", "deleted",
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

/**
 * The note of the event that says the written confirmation of a phone yes was
 * sent. It is a « note » event (no new kind, no migration) with the channel it
 * went by; the screens show it under its own name through `shownKind`.
 */
// ── « فسخ »: a lead taken off the board (0240) ─────────────────────────────────

/**
 * Every lead can leave the board until its annonce is online: one that went
 * online is an annonce on the site, and the site's own tools handle it.
 */
export function mayDeleteLead(status: string): boolean {
  return status !== "online" && status !== "deleted";
}

/** The annonce made at the yes goes with the lead while it never was public. */
export const DELETABLE_LISTING_STATUSES = ["draft", "pending_review", "rejected", "archived"] as const;
export function mayDeleteLeadListing(l: { status: string; published_at: string | null }): boolean {
  return (DELETABLE_LISTING_STATUSES as readonly string[]).includes(l.status) && !l.published_at;
}

/**
 * The account made on the owner's number at the yes goes too when nothing
 * else of it exists: the person never signed in, it holds no other annonce,
 * lead, demande, agence, agence place or payment, and it is not the team's.
 * Otherwise it is somebody's and it stays.
 */
export function dropsLeadAccount(a: {
  signedIn: boolean;
  isAdmin: boolean;
  listings: number;
  otherLeads: number;
  requests: number;
  shops: number;
  memberships: number;
  payments: number;
}): boolean {
  return (
    !a.signedIn && !a.isAdmin && a.listings === 0 && a.otherLeads === 0 &&
    a.requests === 0 && a.shops === 0 && a.memberships === 0 && a.payments === 0
  );
}

export const CONFIRMATION_SENT = "confirmation_sent";

/** The label key of an event: a « note » carrying CONFIRMATION_SENT reads as its own kind. */
export function shownKind(kind: string, note: string | null | undefined): string {
  return kind === "note" && note === CONFIRMATION_SENT ? CONFIRMATION_SENT : kind;
}

export function isStatus(v: unknown): v is LeadStatus {
  return typeof v === "string" && (LEAD_STATUSES as readonly string[]).includes(v);
}
export function isChannel(v: unknown): v is Channel {
  return typeof v === "string" && (CHANNELS as readonly string[]).includes(v);
}

/** The attestation the owner's yes stands for (listings.seller_attestation_version). */
export const TEAM_ATTESTATION = "v1-team";

// ── Phone numbers ───────────────────────────────────────────────────────────

/**
 * A Tunisian number as +216XXXXXXXX, from however it was written: with or
 * without the country code, 00216, spaces, dots or dashes between the pairs,
 * Arabic-Indic digits. Null when it is not eight digits starting like a
 * Tunisian line (2, 3, 4, 5, 7 or 9) — 8x numbers are service lines, not owners.
 */
export function normalizePhone(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let d = latinDigits(input).replace(/\D/g, "");
  if (d.startsWith("00216")) d = d.slice(5);
  else if (d.startsWith("216") && d.length === 11) d = d.slice(3);
  return /^[234579]\d{7}$/.test(d) ? `+216${d}` : null;
}

/** A number written in a post: optional country code, then 8 digits in pairs or triples. */
const PHONE_IN_TEXT = /(?<![\d])(?:(?:\+|00)?216[\s.\-]*)?[234579](?:[\s.\-]?\d){7}(?![\d])/g;

/**
 * Every Tunisian number a post carries, normalised and in order of appearance,
 * each once. A price (« 350 000 ») or a surface never has eight digits, and
 * a run of more than eight is not read as a number at all.
 */
export function extractPhones(text: string): string[] {
  const out: string[] = [];
  for (const m of latinDigits(text).matchAll(PHONE_IN_TEXT)) {
    const p = normalizePhone(m[0]);
    if (p && !out.includes(p)) out.push(p);
  }
  return out;
}

// ── Messages ────────────────────────────────────────────────────────────────

/**
 * A template with {name}-style holes filled in. A hole with nothing to put in
 * it is dropped, and the punctuation around it tidied (« Bonjour , » → « Bonjour, »).
 */
export function fillTemplate(template: string, vars: Record<string, string | null | undefined>): string {
  return template
    .replace(/\{(\w+)\}/g, (_, k: string) => (vars[k] ?? "").trim())
    .replace(/[ \t]+/g, " ")
    .replace(/ +([,.،:;!?؟])/g, "$1")
    .replace(/\(\s*\)/g, "")
    .trim();
}

// ── The draft ───────────────────────────────────────────────────────────────

/**
 * The team's draft: the assistant's fields, plus « السوم عند الطلب » chosen on
 * purpose. Before that choice existed the team typed « 1 » for an unknown price,
 * and 39 annonces said « 1 DT » (owner, 2026-12-05).
 *
 * « المساحة عند الطلب » likewise (owner, 2026-12-07): a post that gives no area
 * goes online without one, said on purpose. Without it, an area under
 * prospect_area_min was saved empty, and the categories that require an area
 * refused the annonce at « Publier » (62 leads stuck at « a dit oui »).
 */
export type ProspectDraft = ListingDraft & { priceOnRequest: boolean; areaOnRequest: boolean };

/**
 * A stored draft read back safely: jsonb can hold anything, and the team edits it by hand.
 * Given where the team's typing is saved:
 * - `minArea` (prospect_area_min): a smaller area is « unknown », never « 1 m² » on the annonce;
 * - `minPrice` (prospect_price_min): a smaller price is no price — « السوم عند الطلب ».
 */
export function readDraft(raw: unknown, opts: { minArea?: number; minPrice?: number } = {}): ProspectDraft {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const num = (v: unknown, min: number, max: number) => {
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
    return Number.isFinite(n) && n >= min && n <= max ? n : null;
  };
  const legal: ListingDraft["legal"] = {};
  const l = (r.legal && typeof r.legal === "object" ? r.legal : {}) as Record<string, unknown>;
  for (const k of ["titled", "buildable", "serviced"] as const) if (typeof l[k] === "boolean") legal[k] = l[k] as boolean;
  const furnished = r.furnished;
  let price = num(r.price, 0, 1_000_000_000);
  let priceOnRequest = r.priceOnRequest === true;
  if (priceOnRequest) price = null;
  else if (price != null && opts.minPrice != null && price < opts.minPrice) {
    price = null;
    priceOnRequest = true;
  }
  const areaOnRequest = r.areaOnRequest === true;
  return {
    deal: r.deal === "rent" ? "rent" : "sale",
    categorySlug: str(r.categorySlug, 60),
    governorate: str(r.governorate, 60),
    delegation: str(r.delegation, 80),
    price,
    priceOnRequest,
    areaOnRequest,
    areaSqm: areaOnRequest ? null : num(r.areaSqm, Math.max(1, opts.minArea ?? 1), 10_000_000),
    rooms: num(r.rooms, 0, 50),
    bathrooms: num(r.bathrooms, 0, 20),
    floor: num(r.floor, 0, 100),
    levels: num(r.levels, 1, 20),
    floorOnly: r.floorOnly === true,
    furnished: furnished === "furnished" || furnished === "semi" || furnished === "unfurnished" ? furnished : null,
    deposit: num(r.deposit, 0, 1_000_000),
    charges: num(r.charges, 0, 100_000),
    availableFrom: str(r.availableFrom, 10),
    minLeaseMonths: num(r.minLeaseMonths, 1, 120),
    legal,
    title: str(r.title, 140),
    description: str(r.description, 4000),
    questions: (Array.isArray(r.questions) ? r.questions : [])
      .map((q) => str(q, 160))
      .filter((q): q is string => !!q)
      .slice(0, 5),
  };
}

/**
 * The body the publish form would have sent for this draft — read by the same
 * `listingFields` as every other annonce, so the team's annonces carry exactly
 * the columns a seller's would.
 */
export function draftToListingBody(
  d: ListingDraft & { priceOnRequest?: boolean },
  o: { categoryId: string; contactName: string | null; contactPhone: string },
): ListingBody {
  const attributes: Record<string, number | boolean> = {};
  if (d.areaSqm != null) attributes.area_sqm = d.areaSqm;
  // « Pièces » and « salles de bain » are not questions of an immeuble (0232): its flats are told by `units`, and a stray S+4 on a building misleads.
  const building = d.categorySlug === BUILDING_SLUG;
  if (d.rooms != null && !building) attributes.rooms = d.rooms;
  if (d.bathrooms != null && !building) attributes.bathrooms = d.bathrooms;
  if (d.floor != null) attributes.floor = d.floor;
  if (d.levels != null) attributes.levels = d.levels;
  if (d.floorOnly) {
    attributes.floor_only = true;
    attributes.levels = 1;
  }
  for (const [k, v] of Object.entries(d.legal)) if (typeof v === "boolean") attributes[k] = v;

  const body: ListingBody = {
    category_id: o.categoryId,
    title: d.title,
    description: d.description,
    price: d.priceOnRequest ? null : d.price,
    price_on_request: d.priceOnRequest === true || d.price == null,
    negotiable: true,
    deal_type: d.deal,
    governorate: d.governorate,
    delegation: d.delegation,
    attributes,
    contact_name: o.contactName,
    contact_phone: o.contactPhone,
    contact_whatsapp: o.contactPhone,
    show_phone: true,
    attestation_version: TEAM_ATTESTATION,
  };
  if (d.deal === "rent") {
    body.deposit_amount = d.deposit;
    body.charges_amount = d.charges;
    body.furnished = d.furnished;
    body.available_from = d.availableFrom;
    body.min_lease_months = d.minLeaseMonths;
  }
  return body;
}

// ── What stands in the way ──────────────────────────────────────────────────

export type ConfirmBlocker =
  | "wrong_step" | "is_agency" | "no_phone" | "do_not_contact" | "no_category" | "category_sale_only" | "no_governorate" | "no_title" | "no_reply" | "no_channel";

/**
 * Why a lead cannot be marked « the owner said yes » yet. The reply is what
 * the owner wrote or said: the team pastes it, and it is the proof of the yes.
 */
export function confirmBlockers(input: {
  status: LeadStatus;
  phone: string | null;
  doNotContact: boolean;
  draft: ListingDraft;
  reply: string;
  channel: Channel | null;
  /** An agency is not an owner: it opens an agence on the site, nothing is published for it. */
  isBroker?: boolean;
}): ConfirmBlocker[] {
  const out: ConfirmBlocker[] = [];
  if (input.status !== "to_contact" && input.status !== "contacted") out.push("wrong_step");
  if (input.isBroker) out.push("is_agency");
  if (!input.phone) out.push("no_phone");
  if (input.doNotContact) out.push("do_not_contact");
  if (!input.draft.categorySlug) out.push("no_category");
  // A whole building is sold, never let (src/lib/listings/deal.ts).
  else if (!categoryAllowsDeal(input.draft.categorySlug, input.draft.deal)) out.push("category_sale_only");
  if (!input.draft.governorate) out.push("no_governorate");
  if (!input.draft.title) out.push("no_title");
  if (input.reply.trim().length < 2) out.push("no_reply");
  if (!input.channel) out.push("no_channel");
  return out;
}

export type PublishBlocker = "wrong_step" | "no_listing" | "photos" | "photos_not_checked" | "no_price" | "no_area";

/** Why a confirmed lead cannot go online yet. `minPhotos` is the site's own minimum (moderation_min_photos). */
export function publishBlockers(input: {
  status: LeadStatus;
  hasListing: boolean;
  photoCount: number;
  minPhotos: number;
  photosChecked: boolean;
  draft: ListingDraft & { priceOnRequest?: boolean; areaOnRequest?: boolean };
  /** The site's own switch for this deal (price_on_request_sale / _rent): off, a price is required. */
  onRequestAllowed?: boolean;
  /** The category asks an area for this deal (category_attributes, required). */
  areaRequired?: boolean;
  /** prospect_area_on_request: off, a required area must be typed. */
  areaOnRequestAllowed?: boolean;
}): PublishBlocker[] {
  const out: PublishBlocker[] = [];
  if (input.status !== "confirmed") out.push("wrong_step");
  if (!input.hasListing) out.push("no_listing");
  if (input.photoCount < Math.max(1, input.minPhotos)) out.push("photos");
  if (!input.photosChecked) out.push("photos_not_checked");
  // No price: fine only when « السوم عند الطلب » was chosen and the site offers it.
  if (input.draft.price == null && !(input.draft.priceOnRequest && input.onRequestAllowed !== false)) out.push("no_price");
  // No area where the category asks one: fine only when « المساحة عند الطلب » was chosen and the console offers it.
  if (input.areaRequired && input.draft.areaSqm == null && !areaWaived(input.draft, input.areaOnRequestAllowed)) out.push("no_area");
  return out;
}

/** « المساحة عند الطلب » chosen, and the console offers it (prospect_area_on_request). */
export function areaWaived(draft: { areaOnRequest?: boolean }, allowed: boolean | undefined): boolean {
  return draft.areaOnRequest === true && allowed !== false;
}

/**
 * The category's required questions this annonce leaves unanswered (the same
 * check as the seller's submit), less the area when it is « عند الطلب ». Only
 * the area: rooms and the rest are still asked.
 */
export function unansweredQuestions(
  questions: readonly { field_key: string; deal_types: readonly string[] | null }[],
  deal: string,
  attrs: Record<string, unknown>,
  opts: { areaWaived: boolean; outOfBounds: (key: string, value: unknown) => boolean },
): string[] {
  return questions
    .filter((q) => !q.deal_types || q.deal_types.length === 0 || q.deal_types.includes(deal))
    .filter((q) => !(opts.areaWaived && q.field_key === "area_sqm"))
    .filter((q) => {
      const v = attrs[q.field_key];
      return v == null || String(v).trim() === "" || opts.outOfBounds(q.field_key, v);
    })
    .map((q) => q.field_key);
}

/** How a lead moves when something is recorded on it. */
export function statusAfter(current: LeadStatus, kind: EventKind): LeadStatus {
  if (current === "online") return current;
  switch (kind) {
    case "contacted":
    case "no_answer":
    case "thinking":
    case "interested":
      return current === "to_contact" ? "contacted" : current;
    case "refused":
    case "wrong_number":
      return current === "confirmed" ? current : "declined";
    case "confirmed":
      return "confirmed";
    case "published":
      return "online";
    default:
      return current;
  }
}

/** Contacts a member may still make today (the daily cap protects the number we write from). */
export function contactsLeft(cap: number, madeToday: number): number {
  return Math.max(0, cap - madeToday);
}

/** The start of today in Tunisia (UTC+1, no daylight saving), as an ISO instant. */
export function startOfTunisiaDay(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + 3_600_000);
  const day = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
  return new Date(day - 3_600_000).toISOString();
}

/** « للبيع » / « للكراء » (« à vendre » / « à louer »): what the annonce is for, in the message's language. */
export function dealWord(deal: "sale" | "rent", language: "ar" | "fr"): string {
  if (language === "fr") return deal === "rent" ? "à louer" : "à vendre";
  return deal === "rent" ? "للكراء" : "للبيع";
}

/** The one line that names the property in a message: the title, else what the draft says. */
export function propertyLine(d: ListingDraft): string {
  if (d.title) return d.title;
  return [d.delegation ?? d.governorate, d.areaSqm != null ? `${d.areaSqm} m²` : null].filter(Boolean).join(" · ");
}

/** A path the owner's folder could hold, as the publish form writes them. */
export function photoPathOf(sellerId: string, path: unknown): string | null {
  if (typeof path !== "string" || path.length > 300) return null;
  const escaped = sellerId.replace(/[^a-f0-9-]/gi, "");
  return new RegExp(`^${escaped}/annonce-[0-9]+-[0-9]+-[0-9]+\\.[a-z0-9]{1,5}$`).test(path) ? path : null;
}

// ── The daily reminder and the team's figures ───────────────────────────────

/** What is waiting for one member of the team (src/lib/prospection/daily.ts). */
export type Digest = { followUps: number; yes: number; noSms: number };

export function digestIsEmpty(d: Digest): boolean {
  return d.followUps + d.yes + d.noSms === 0;
}

/** The notice's own words in French (the bell translates it from the kind and its variables). */
export function digestText(d: Digest): string {
  return [
    d.followUps > 0 ? `${d.followUps} à relancer` : null,
    d.yes > 0 ? `${d.yes} « oui » à finaliser` : null,
    d.noSms > 0 ? `${d.noSms} SMS à renvoyer` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Leads that ended before this instant lose the post's text and the poster's name. */
export function retentionCutoff(days: number, now: Date = new Date()): string {
  return new Date(now.getTime() - Math.max(1, days) * 86_400_000).toISOString();
}

/** A share as a whole percent, or null when there is nothing to divide by. */
export function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

/** The ranges the board's figures can be read over, in days (1 = today). */
export const RANGES = [1, 7, 30] as const;
export type Range = (typeof RANGES)[number];

export function asRange(v: unknown): Range {
  const n = Number(v);
  return (RANGES as readonly number[]).includes(n) ? (n as Range) : 7;
}

/** Where a range starts: today's midnight in Tunisia, or that many days back from it. */
export function rangeStart(range: Range, now: Date = new Date()): string {
  const today = Date.parse(startOfTunisiaDay(now));
  return new Date(today - (range - 1) * 86_400_000).toISOString();
}

/** How long a « oui » may wait for its photos before the member is reminded. */
const YES_WAITING_HOURS = 24;

export type WaitingRow = {
  id: string;
  status: string;
  assigned_to: string | null;
  created_by: string | null;
  confirmed_by: string | null;
  follow_up_at: string | null;
  confirmed_at: string | null;
  sms_sent_at: string | null;
  published_at: string | null;
};

/**
 * What is waiting for each member of the team: owners to write to again (a
 * follow-up date that has come), « oui » whose photos are still missing after a
 * day, and annonces online whose SMS never left. Each goes to the lead's
 * responsible member (else whoever made it).
 */
export function digestsOf(rows: readonly WaitingRow[], now: Date = new Date()): Map<string, Digest> {
  const out = new Map<string, Digest>();
  const bump = (member: string | null, key: keyof Digest) => {
    if (!member) return;
    const d = out.get(member) ?? { followUps: 0, yes: 0, noSms: 0 };
    d[key]++;
    out.set(member, d);
  };
  for (const r of rows) {
    const member = r.assigned_to ?? r.confirmed_by ?? r.created_by;
    if ((r.status === "to_contact" || r.status === "contacted") && r.follow_up_at && Date.parse(r.follow_up_at) <= now.getTime()) {
      bump(member, "followUps");
    } else if (r.status === "confirmed" && r.confirmed_at && Date.parse(r.confirmed_at) <= now.getTime() - YES_WAITING_HOURS * 3_600_000) {
      bump(member, "yes");
    } else if (r.status === "online" && !r.sms_sent_at && r.published_at && Date.parse(r.published_at) <= now.getTime() - 3_600_000) {
      bump(member, "noSms");
    }
  }
  return out;
}

// ── The team's day, for the owner ───────────────────────────────────────────

/** What one member did over a period: the events the figures count. */
export type MemberFigures = { actorId: string; created: number; contacted: number; yes: number; online: number; refused: number; noAnswer: number };

/** The event kinds the figures count (the rest — notes, SMS, assignments — is shown in the day's detail). */
export const FIGURE_KINDS = ["created", "contacted", "confirmed", "published", "refused", "no_answer"] as const;

/** Per member: leads made, first contacts, yeses, annonces put online, refusals and silences; most contacts first. */
export function countFigures(rows: readonly { actor_id: string | null; kind: string }[]): MemberFigures[] {
  const by = new Map<string, MemberFigures>();
  for (const r of rows) {
    if (!r.actor_id || !(FIGURE_KINDS as readonly string[]).includes(r.kind)) continue;
    const m = by.get(r.actor_id) ?? { actorId: r.actor_id, created: 0, contacted: 0, yes: 0, online: 0, refused: 0, noAnswer: 0 };
    if (r.kind === "created") m.created++;
    else if (r.kind === "contacted") m.contacted++;
    else if (r.kind === "confirmed") m.yes++;
    else if (r.kind === "published") m.online++;
    else if (r.kind === "refused") m.refused++;
    else m.noAnswer++;
    by.set(r.actor_id, m);
  }
  return [...by.values()].sort((a, b) => b.contacted - a.contacted);
}

/** The date in Tunisia (UTC+1, no daylight saving) as YYYY-MM-DD. */
export function tunisiaDay(now: Date = new Date()): string {
  return new Date(now.getTime() + 3_600_000).toISOString().slice(0, 10);
}

/** The hour of the day in Tunisia, 0–23. */
export function tunisiaHour(now: Date = new Date()): number {
  return new Date(now.getTime() + 3_600_000).getUTCHours();
}

/** The report page's `?day=`: a real date no later than today and no older than a year, else today. */
export function asDay(v: unknown, now: Date = new Date()): string {
  const today = tunisiaDay(now);
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return today;
  const t = Date.parse(`${v}T00:00:00Z`);
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== v) return today;
  if (v > today || t < Date.parse(`${today}T00:00:00Z`) - 365 * 86_400_000) return today;
  return v;
}

/** Midnight to midnight in Tunisia of a YYYY-MM-DD, as instants. */
export function dayBounds(day: string): { start: string; end: string } {
  const start = Date.parse(`${day}T00:00:00Z`) - 3_600_000;
  return { start: new Date(start).toISOString(), end: new Date(start + 86_400_000).toISOString() };
}

/** Today and the days before it, newest first (the report page's day strip). */
export function lastDays(now: Date = new Date(), count = 14): string[] {
  const today = Date.parse(`${tunisiaDay(now)}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => new Date(today - i * 86_400_000).toISOString().slice(0, 10));
}

/** « 14/11 » for 2026-11-14. */
export function dayLabel(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

/** One member's day, as the evening notice and the report page read it. */
export type ReportRow = Omit<MemberFigures, "actorId"> & { name: string };

/** « Smartimmo 12 · 3 · 1 »: first messages · yeses · annonces online. The bell words the rest around it. */
export function reportLine(r: ReportRow): string {
  return `${r.name} ${r.contacted} · ${r.yes} · ${r.online}`;
}

export function reportText(rows: readonly ReportRow[]): string {
  return rows.map(reportLine).join(" | ");
}

/**
 * Does a post read like an agency's rather than a private owner's? A hint for the
 * member, never a decision: a commission, an office, « agence », « وكالة ». The
 * member says which it is (the lead's « agence / particulier » choice).
 */
export function looksLikeAgency(text: string): boolean {
  return /\b(agence|agences|immobili[eè]re|promoteur|commission|frais d'agence)\b|وكالة|وكالات|عمولة|سمسار|مكتب|وساطة|شركة عقارية/i.test(text);
}
