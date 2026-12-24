import { randomBytes } from "node:crypto";
import type { getServiceSupabase } from "@/lib/supabase/admin";
import { audit } from "@/lib/admin/audit";
import { deleteAccount, deleteListings } from "@/lib/admin/deletion";
import { callJson } from "@/lib/ai/server";
import {
  buildSystemPrompt, LISTING_DRAFT_SCHEMA, normalizeListingDraft, type DraftCategory, type ListingDraft,
} from "@/lib/ai/listing";
import { phoneEmail } from "@/lib/auth/phoneEmail";
import { recordConsents } from "@/lib/consents/server";
import { categoryLabel } from "@/lib/i18n";
import { attributeOutOfBounds, listingFields } from "@/lib/listings/input";
import { asDealType } from "@/lib/listings/deal";
import { missingPhotos } from "@/lib/listings/storage";
import { log } from "@/lib/log";
import { moderationSettings, publishOrQueue } from "@/lib/moderation/server";
import { redactContacts } from "@/lib/moderation/rules";
import { accountAllowance, takePlace, takePlaceBeyondLimit } from "@/lib/places/server";
import { getSettings } from "@/lib/settings/server";
import { settleGovernorate } from "@/lib/geo/placeGovernorate";
import type { TunisianGovernorate } from "@/lib/tunisia";
import {
  areaWaived, confirmBlockers, countFigures, dealWord, draftToListingBody, dropsLeadAccount, FIGURE_KINDS, fillTemplate, mayDeleteLead, mayDeleteLeadListing, photoPathOf, propertyLine, publishBlockers, readDraft, startOfTunisiaDay, statusAfter, unansweredQuestions,
  type Channel, type ConfirmBlocker, type MemberFigures, type PublishBlocker,
} from "./model";
import { addEvent, loadLead, syncLeadWithListing, tokenHash, type LeadRow } from "./online";

// What the screens and routes import from here; the lead's life once online lives in ./online.
export { addEvent, loadLead, loadOwnLead, LEAD_COLUMNS, mintManageToken, sendOwnerSms, syncLeadWithListing, type LeadRow } from "./online";

type Admin = NonNullable<ReturnType<typeof getServiceSupabase>>;

const pLog = log.scope("prospection");

// ── What was done ───────────────────────────────────────────────────────────

/**
 * The messages a member sent today (the daily cap counts these). A phone call
 * is not one: the cap protects the number the team writes from, and a call
 * cannot get a number blocked (2026-11-16: the team calls first).
 */
export async function contactsToday(admin: Admin, actorId: string): Promise<number> {
  const { count } = await admin
    .from("prospect_events")
    .select("id", { count: "exact", head: true })
    .eq("actor_id", actorId)
    .eq("kind", "contacted")
    .or("channel.is.null,channel.neq.call")
    .gte("created_at", startOfTunisiaDay());
  return count ?? 0;
}

// ── The « ne pas contacter » list ───────────────────────────────────────────

export async function isDoNotContact(admin: Admin, phone: string | null): Promise<boolean> {
  if (!phone) return false;
  const { data } = await admin.from("prospect_dnc").select("phone").eq("phone", phone).maybeSingle();
  return Boolean(data);
}

export async function addDoNotContact(admin: Admin, phone: string, actorId: string, reason: string): Promise<void> {
  await admin.from("prospect_dnc").upsert({ phone, reason: reason.slice(0, 300), added_by: actorId }, { onConflict: "phone" });
}

// ── Before a lead is made ───────────────────────────────────────────────────

export type Warnings = {
  doNotContact: boolean;
  /** The number already has an account on Mazed Immo: the owner is a member. */
  member: { id: string; name: string | null } | null;
  /** How many other leads hold the same number or the same post. */
  others: number;
  /**
   * Those leads, for every member to read (2026-12-02, the owner: « let them see
   * their colleagues' work too, so the same number is not put up twice »): who
   * made it, where it stands, its annonce. It used to be a count only.
   */
  otherLeads: OtherLead[];
  /**
   * The owner's account already holds every place it may (the free ones, or its
   * agence's plan): nothing more can be put online for them, except by the
   * whole-console admin. Null when the number has no account or has room left.
   */
  full: { used: number; limit: number } | null;
};

export type OtherLead = {
  id: string;
  status: string;
  createdAt: string;
  /** The team member who made it. */
  member: string | null;
  /** Its annonce, once there is one. */
  listing: { id: string; reference: string | null; status: string } | null;
};

export async function leadWarnings(
  admin: Admin,
  /** `excludeId`: another lead to leave out of the count; `listingId`: this lead's own annonce, whose place is the one in question. */
  input: { phone: string | null; sourceUrl: string | null; excludeId?: string; listingId?: string | null },
): Promise<Warnings> {
  const [dnc, member, byPhone, byUrl] = await Promise.all([
    isDoNotContact(admin, input.phone),
    input.phone
      ? admin.from("profiles").select("id, full_name").eq("phone", input.phone).maybeSingle()
      : Promise.resolve({ data: null }),
    // The newest six of each, and the whole count for the number (a number can have eighteen).
    input.phone
      ? admin.from("prospect_leads").select(OTHER_LEAD_COLUMNS, { count: "exact" }).eq("phone", input.phone).neq("status", "deleted").order("created_at", { ascending: false }).limit(6)
      : Promise.resolve({ data: [], count: 0 }),
    input.sourceUrl
      ? admin.from("prospect_leads").select(OTHER_LEAD_COLUMNS).eq("source_url", input.sourceUrl).neq("status", "deleted").order("created_at", { ascending: false }).limit(6)
      : Promise.resolve({ data: [] }),
  ]);
  const seen = new Map<string, OtherLeadRow>();
  for (const r of [...(byPhone.data ?? []), ...(byUrl.data ?? [])] as OtherLeadRow[]) {
    if (r.id !== input.excludeId) seen.set(r.id, r);
  }
  const otherLeads = await describeOtherLeads(admin, [...seen.values()]);
  // The number's whole count, less this lead itself when it holds the number.
  const phoneCount = Number((byPhone as { count?: number | null }).count ?? 0);
  const others = Math.max(seen.size, input.excludeId && input.phone ? phoneCount - 1 : phoneCount);
  const m = member.data as { id: string; full_name: string | null } | null;
  let full: Warnings["full"] = null;
  if (m) {
    const room = await accountAllowance(admin, m.id, (await getSettings()).free_listing_limit, input.listingId ?? undefined);
    if (room.left <= 0) full = { used: room.used, limit: room.limit };
  }
  return { doNotContact: dnc, member: m ? { id: m.id, name: m.full_name } : null, others, otherLeads, full };
}

const OTHER_LEAD_COLUMNS = "id, status, created_at, created_by, listing_id";
type OtherLeadRow = { id: string; status: string; created_at?: string | null; created_by?: string | null; listing_id?: string | null };

/** The other leads with their member's name and their annonce, newest first. */
async function describeOtherLeads(admin: Admin, rows: OtherLeadRow[]): Promise<OtherLead[]> {
  if (rows.length === 0) return [];
  const memberIds = [...new Set(rows.map((r) => r.created_by).filter((v): v is string => !!v))];
  const listingIds = [...new Set(rows.map((r) => r.listing_id).filter((v): v is string => !!v))];
  const [members, listings] = await Promise.all([
    memberIds.length ? admin.from("profiles").select("id, full_name").in("id", memberIds) : Promise.resolve({ data: [] }),
    listingIds.length ? admin.from("listings").select("id, reference, status").in("id", listingIds) : Promise.resolve({ data: [] }),
  ]);
  const names = new Map<string, string | null>();
  for (const p of (Array.isArray(members.data) ? members.data : []) as { id: string; full_name: string | null }[]) names.set(p.id, p.full_name);
  const byId = new Map<string, { id: string; reference: string | null; status: string }>();
  for (const l of (Array.isArray(listings.data) ? listings.data : []) as { id: string; reference: string | null; status: string }[]) byId.set(l.id, l);
  return rows
    .map((r) => ({
      id: r.id,
      status: r.status,
      createdAt: r.created_at ?? "",
      member: r.created_by ? (names.get(r.created_by) ?? null) : null,
      listing: r.listing_id ? (byId.get(r.listing_id) ?? null) : null,
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// ── Reading the post ────────────────────────────────────────────────────────

async function draftCategories(admin: Admin): Promise<DraftCategory[]> {
  const { data } = await admin
    .from("categories")
    .select("slug, label_fr, label_ar, kind, parent_id")
    .eq("is_active", true);
  return (data ?? [])
    .filter((c) => c.parent_id != null)
    .map((c) => ({
      slug: c.slug as string,
      label: categoryLabel(c as { label_fr: string; label_ar: string | null }, "fr"),
      kind: c.kind as string,
    }));
}

/**
 * The post, read into a draft by the same assistant as « Décrivez votre bien
 * en une phrase » (src/lib/ai/listing.ts): only what the post says, the rest
 * left empty and turned into questions. Numbers and links are removed before
 * the text leaves the site. When the assistant is off or out of budget, the
 * team fills the draft by hand: nothing else depends on it.
 */
export async function readPost(
  admin: Admin,
  actorId: string,
  text: string,
): Promise<{ ok: true; draft: ListingDraft; language: "ar" | "fr" } | { ok: false; reason: "unavailable" | "refused" | "failed" }> {
  const source = text.trim().slice(0, 4000);
  const [categories, settings] = await Promise.all([draftCategories(admin), getSettings()]);
  // The console's switch (Réglages, ai_prospect_fast_model): Haiku reads the post instead of Opus.
  const model = settings.ai_prospect_fast_model ? ("claude-haiku-5-5" as const) : undefined;
  const out = await callJson({
    admin,
    userId: actorId,
    feature: "prospect_draft",
    model,
    system: buildSystemPrompt(categories),
    user: redactContacts(source),
    schema: LISTING_DRAFT_SCHEMA as unknown as Record<string, unknown>,
  });
  if (!out.ok) return { ok: false, reason: out.reason };
  const language = (out.data as { language?: unknown } | null)?.language === "fr" ? "fr" : "ar";
  const draft = normalizeListingDraft(out.data, { categories, sourceText: source });
  // The governorate, settled from the model's reading, the site's place lists and
  // the governorates the post writes itself, any spelling (src/lib/geo/placeGovernorate.ts):
  // « Menzah 5 » → Ariana, « Bhira, Bizerte » → Bizerte, « à Qibli – route de Gabès » → Kebili.
  draft.governorate = settleGovernorate({ model: draft.governorate as TunisianGovernorate | null, place: draft.delegation, text: source });
  // The same floor as the team's typing (prospect_area_min): a post's « 1 » or « 6 m² » is no area.
  if (draft.areaSqm != null && draft.areaSqm < settings.prospect_area_min) draft.areaSqm = null;
  return { ok: true, draft, language };
}

// ── The owner's yes ─────────────────────────────────────────────────────────

async function categoryId(admin: Admin, slug: string): Promise<string | null> {
  const { data } = await admin
    .from("categories")
    .select("id, parent_id, is_active")
    .eq("slug", slug)
    .maybeSingle();
  return data && data.is_active && data.parent_id != null ? (data.id as string) : null;
}

/**
 * The account of an owner who said yes: found by their number, or made with a
 * password nobody knows — the owner sets their own through « mot de passe
 * oublié » (a code by SMS), the way any member does. A suspended account is
 * never used.
 */
async function ensureSeller(
  admin: Admin,
  input: { phone: string; name: string | null; language: "ar" | "fr" },
): Promise<{ ok: true; id: string; created: boolean } | { ok: false; error: "seller_suspended" | "account_failed" }> {
  const find = async () => {
    const { data } = await admin.from("profiles").select("id, banned_at").eq("phone", input.phone).maybeSingle();
    return data as { id: string; banned_at: string | null } | null;
  };
  const existing = await find();
  if (existing) return existing.banned_at ? { ok: false, error: "seller_suspended" } : { ok: true, id: existing.id, created: false };

  const { data: made, error } = await admin.auth.admin.createUser({
    email: phoneEmail(input.phone),
    password: randomBytes(24).toString("base64url"),
    email_confirm: true,
    // The number the owner confirmed: app_metadata is the server's (0226), user_metadata is the visitor's.
    app_metadata: { phone: input.phone },
    user_metadata: { full_name: input.name, phone: input.phone, language: input.language },
  });
  if (error || !made.user) {
    // A race with another lead of the same owner, or a profile made meanwhile.
    const again = await find();
    if (again && !again.banned_at) return { ok: true, id: again.id, created: false };
    pLog.error(`account for ${input.phone} failed: ${error?.message ?? "no user"}`);
    return { ok: false, error: "account_failed" };
  }
  return { ok: true, id: made.user.id, created: true };
}

export type ConfirmResult =
  | { ok: true; listingId: string; sellerId: string; createdAccount: boolean }
  | { ok: false; error: "not_found" | "blocked" | "bad_category" | "seller_suspended" | "account_failed" | "listing_failed"; blockers?: ConfirmBlocker[] };

/**
 * « Il a dit oui »: the account on the owner's number, their consent to the
 * terms (kept with the words they answered), and a draft annonce in it from
 * the lead's draft. Nothing goes online here: the photos come next.
 */
export async function confirmLead(
  admin: Admin,
  input: { leadId: string; actorId: string; reply: string; channel: Channel | null },
): Promise<ConfirmResult> {
  const lead = await loadLead(admin, input.leadId);
  if (!lead) return { ok: false, error: "not_found" };
  const draft = readDraft(lead.draft);
  const blockers = confirmBlockers({
    status: lead.status,
    phone: lead.phone,
    doNotContact: await isDoNotContact(admin, lead.phone),
    draft,
    reply: input.reply,
    channel: input.channel,
    isBroker: lead.is_broker,
  });
  if (blockers.length > 0) return { ok: false, error: "blocked", blockers };

  const cat = await categoryId(admin, draft.categorySlug!);
  if (!cat) return { ok: false, error: "bad_category" };

  const seller = await ensureSeller(admin, { phone: lead.phone!, name: lead.poster_name, language: lead.language });
  if (!seller.ok) return seller;

  // The owner answered a message that asked for exactly this: the terms and the
  // privacy policy (accepted together), kept with the version they were shown.
  const { legal_version } = await getSettings();
  await recordConsents(
    admin,
    seller.id,
    [{ kind: "terms", granted: true }, { kind: "privacy", granted: true }],
    legal_version,
    "team",
  );

  const now = new Date().toISOString();
  const fields = listingFields(draftToListingBody(draft, { categoryId: cat, contactName: lead.poster_name, contactPhone: lead.phone! }));
  const { data: created, error } = await admin
    .from("listings")
    .insert({ ...fields, seller_id: seller.id, status: "draft", team_confirmed_at: now })
    .select("id")
    .single();
  if (error || !created) {
    pLog.error(`draft for lead ${lead.id} failed: ${error?.message ?? "no row"}`);
    return { ok: false, error: "listing_failed" };
  }

  await admin
    .from("prospect_leads")
    .update({
      status: statusAfter(lead.status, "confirmed"),
      seller_id: seller.id,
      listing_id: created.id,
      confirmation_text: input.reply.trim().slice(0, 2000),
      confirmation_channel: input.channel,
      confirmed_at: now,
      confirmed_by: input.actorId,
      outcome: null,
      follow_up_at: null,
    })
    .eq("id", lead.id);
  await addEvent(admin, lead.id, input.actorId, "confirmed", { channel: input.channel, note: input.reply });
  await audit(admin, input.actorId, {
    action: "prospect.confirm",
    targetType: "listing",
    targetId: created.id as string,
    note: `lead ${lead.id} · ${lead.phone} · ${input.channel}`,
  });
  return { ok: true, listingId: created.id as string, sellerId: seller.id, createdAccount: seller.created };
}

/**
 * The lead's draft written to its annonce again, while that annonce is still a
 * draft: the team corrects a price or a title after the yes and the annonce
 * follows. Only the columns the form would set.
 */
export async function syncDraftToListing(admin: Admin, lead: LeadRow): Promise<boolean> {
  if (!lead.listing_id || !lead.phone) return false;
  const draft = readDraft(lead.draft);
  if (!draft.categorySlug) return false;
  const cat = await categoryId(admin, draft.categorySlug);
  if (!cat) return false;
  const fields = listingFields(draftToListingBody(draft, { categoryId: cat, contactName: lead.poster_name, contactPhone: lead.phone }));
  const { error } = await admin
    .from("listings")
    .update(fields)
    .eq("id", lead.listing_id)
    .in("status", ["draft", "rejected"]);
  return !error;
}

// ── Photos ──────────────────────────────────────────────────────────────────

const SAFE_EXT = /^[a-z0-9]{1,5}$/;

/** Signed upload URLs into the owner's own folder, the way the publish form gets them. */
export async function mintPhotoUrls(admin: Admin, sellerId: string, exts: string[]): Promise<{ path: string; signedUrl: string }[] | null> {
  const stamp = Date.now();
  const minted = await Promise.all(
    exts.map(async (raw, i) => {
      const ext = SAFE_EXT.test(raw.toLowerCase()) ? raw.toLowerCase() : "webp";
      const path = `${sellerId}/annonce-${stamp}-${Math.round(Math.random() * 1e6)}-${i}.${ext}`;
      const { data, error } = await admin.storage.from("properties").createSignedUploadUrl(path);
      return error || !data?.signedUrl ? null : { path, signedUrl: data.signedUrl };
    }),
  );
  return minted.every((m) => m !== null) ? (minted as { path: string; signedUrl: string }[]) : null;
}

/** The gallery as it should end up, in order: replaces the rows of the annonce. */
export async function savePhotos(admin: Admin, lead: LeadRow, paths: unknown, max: number): Promise<{ ok: true; paths: string[] } | { ok: false; error: "not_confirmed" | "save_failed" }> {
  if (!lead.listing_id || !lead.seller_id) return { ok: false, error: "not_confirmed" };
  const clean = (Array.isArray(paths) ? paths : [])
    .map((p) => photoPathOf(lead.seller_id!, p))
    .filter((p): p is string => !!p)
    .slice(0, max);
  await admin.from("listing_photos").delete().eq("listing_id", lead.listing_id);
  if (clean.length > 0) {
    const { error } = await admin
      .from("listing_photos")
      .insert(clean.map((storage_path, sort_order) => ({ listing_id: lead.listing_id, storage_path, sort_order })));
    if (error) return { ok: false, error: "save_failed" };
  }
  return { ok: true, paths: clean };
}

// ── Going online ────────────────────────────────────────────────────────────

export type PublishResult =
  | { ok: true; outcome: "published" | "pending_review"; sms: { sent: boolean; error?: string } | null }
  | {
      ok: false;
      error: "not_found" | "blocked" | "listing_missing" | "photo_missing" | "attribute_required" | "not_submittable" | "taken_down" | "free_limit_reached" | "failed";
      blockers?: PublishBlocker[];
      fields?: string[];
    };

/**
 * The annonce of a lead that said yes goes through the same door as any other
 * (a free place, then the moderation rules) — with one difference: a member of
 * the team vouched for it, so it is not read as a stranger's first annonce.
 * Everything else still applies: banned words, a contact in the text, a price
 * out of range, too few photos.
 */
export async function publishLead(
  admin: Admin,
  /**
   * `unlimited`: the caller is the whole-console admin, who is not held to the
   * owner's places (the free ones, or the plan): the annonce goes through the
   * moderation rules and nothing else. A member of the team is held to them.
   */
  input: { leadId: string; actorId: string; photosChecked: boolean; origin: string; unlimited?: boolean },
): Promise<PublishResult> {
  const lead = await loadLead(admin, input.leadId);
  if (!lead) return { ok: false, error: "not_found" };
  if (!lead.listing_id || !lead.seller_id) return { ok: false, error: "listing_missing" };

  const settings = await moderationSettings(admin);
  const draft = readDraft(lead.draft);
  const { count: photoCount } = await admin
    .from("listing_photos")
    .select("id", { count: "exact", head: true })
    .eq("listing_id", lead.listing_id);
  const site = await getSettings();
  const blockers = publishBlockers({
    status: lead.status,
    hasListing: true,
    photoCount: photoCount ?? 0,
    minPhotos: settings.minPhotos,
    photosChecked: input.photosChecked,
    draft,
    onRequestAllowed: draft.deal === "rent" ? site.price_on_request_rent : site.price_on_request_sale,
  });
  if (blockers.length > 0) return { ok: false, error: "blocked", blockers };
  if ((await missingPhotos(admin, lead.listing_id)).length > 0) return { ok: false, error: "photo_missing" };

  const { data: listing } = await admin
    .from("listings")
    .select("id, seller_id, category_id, status, attributes, deal_type, shop_id")
    .eq("id", lead.listing_id)
    .maybeSingle();
  if (!listing) return { ok: false, error: "listing_missing" };

  // Every question the category requires for this deal, answered with a
  // figure a property can have (the same check as the seller's submit) — but
  // the area, when the team chose « المساحة عند الطلب » (2026-12-07).
  const { data: questions } = await admin
    .from("category_attributes")
    .select("field_key, deal_types")
    .eq("category_id", listing.category_id)
    .eq("required", true);
  const unanswered = unansweredQuestions(
    (questions ?? []) as { field_key: string; deal_types: string[] | null }[],
    asDealType(listing.deal_type as string | null),
    (listing.attributes ?? {}) as Record<string, unknown>,
    { areaWaived: areaWaived(draft, site.prospect_area_on_request), outOfBounds: attributeOutOfBounds },
  );
  if (unanswered.length > 0) return { ok: false, error: "attribute_required", fields: unanswered };

  const from = ["draft", "rejected", "pending_payment"];
  if (!from.includes(listing.status as string)) return { ok: false, error: "not_submittable" };
  // Whether this publication goes past the owner's places, for the audit line.
  let beyond = false;
  if (input.unlimited) {
    beyond = (await accountAllowance(admin, lead.seller_id, settings.freeLimit, lead.listing_id)).left <= 0;
    const taken = await takePlaceBeyondLimit(admin, { userId: lead.seller_id, listingId: lead.listing_id }, { from, to: "pending_review" });
    if (!taken.ok) return { ok: false, error: taken.reason };
  } else {
    const taken = await takePlace(
      admin,
      { userId: lead.seller_id, listingId: lead.listing_id, shopId: (listing.shop_id as string | null) ?? null, fromStatus: String(listing.status) },
      settings.freeLimit,
      { from, to: "pending_review" },
    );
    if (!taken.ok) {
      if (taken.reason === "taken_down") return { ok: false, error: "taken_down" };
      if (taken.reason === "not_submittable") return { ok: false, error: "not_submittable" };
      return { ok: false, error: "free_limit_reached" };
    }
  }

  const outcome = await publishOrQueue(admin, lead.listing_id, settings, {}, { vouched: true });
  if (outcome.status === "error") {
    pLog.error(`publish of lead ${lead.id} failed`, { error: String((outcome.error as Error)?.message ?? outcome.error) });
    return { ok: false, error: "failed" };
  }

  await audit(admin, input.actorId, { action: "prospect.publish", targetType: "listing", targetId: lead.listing_id, note: `lead ${lead.id} · ${outcome.status}${beyond ? " · beyond the owner's limit" : ""}` });

  // Online: publishListing already marked the lead online and sent the SMS (src/lib/prospection/online.ts).
  // Held for an admin by the rules (or by « moderation_auto_publish » being off): the lead stays at « a dit oui »
  // with a note, and the same hook does both once the admin approves.
  if (outcome.status === "pending_review") {
    await addEvent(admin, lead.id, input.actorId, "note", { note: "pending_review" });
    return { ok: true, outcome: "pending_review", sms: null };
  }
  const after = await loadLead(admin, lead.id);
  const online = after ? await syncLeadWithListing(admin, after) : null;
  return {
    ok: true,
    outcome: "published",
    sms: online?.sms_sent_at ? { sent: true } : { sent: false, error: online?.sms_error ?? undefined },
  };
}

// ── The owner's private link, and the SMS that carries it ───────────────────

export type ManagedListing = { id: string; seller_id: string; status: string; title: string; deal_type: string | null };

/** The annonce a private link opens, or null when the link is wrong, old, or the annonce gone. */
export async function findManagedListing(admin: Admin, token: string): Promise<ManagedListing | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const { data: row } = await admin
    .from("listing_manage_tokens")
    .select("listing_id, seller_id, expires_at")
    .eq("token_hash", tokenHash(token))
    .maybeSingle();
  if (!row || new Date(row.expires_at as string).getTime() < Date.now()) return null;
  const { data: listing } = await admin
    .from("listings")
    .select("id, seller_id, status, title, deal_type")
    .eq("id", row.listing_id)
    .eq("seller_id", row.seller_id)
    .maybeSingle();
  return (listing as ManagedListing | null) ?? null;
}

export async function touchManageToken(admin: Admin, token: string): Promise<void> {
  await admin.from("listing_manage_tokens").update({ last_used_at: new Date().toISOString() }).eq("token_hash", tokenHash(token));
}

// ── The first message ───────────────────────────────────────────────────────

/** The message that asks the owner for their yes, filled in for this lead. */
export async function askMessage(lead: LeadRow, origin: string): Promise<string> {
  const s = await getSettings();
  // An agency gets the agencies' message: it is invited to open an agence, nothing is published for it.
  // (A lead that already said yes, or has its annonce, is an owner's whatever its old « broker » flag says.)
  if (lead.is_broker && !lead.listing_id && lead.status !== "confirmed" && lead.status !== "online") {
    return fillTemplate(lead.language === "fr" ? s.prospect_ask_agency_fr : s.prospect_ask_agency_ar, {
      name: lead.poster_name,
      link: `${origin}/${lead.language}/pro`,
    });
  }
  return fillTemplate(lead.language === "fr" ? s.prospect_ask_fr : s.prospect_ask_ar, {
    name: lead.poster_name,
    property: propertyLine(readDraft(lead.draft)),
    deal: dealWord(readDraft(lead.draft).deal, lead.language),
    terms: `${origin}/${lead.language}/terms`,
  });
}

/**
 * The message sent AFTER the owner said yes by phone: it writes the agreement
 * down (the publication, who they are to the property, the terms) so the owner
 * has it in writing and can still say no.
 */
export async function confirmMessage(lead: LeadRow, origin: string): Promise<string> {
  const s = await getSettings();
  const draft = readDraft(lead.draft);
  return fillTemplate(lead.language === "fr" ? s.prospect_confirm_fr : s.prospect_confirm_ar, {
    name: lead.poster_name,
    property: propertyLine(draft),
    deal: dealWord(draft.deal, lead.language),
    terms: `${origin}/${lead.language}/terms`,
  });
}

// ── The team's figures ──────────────────────────────────────────────────────

export type { MemberFigures };

/** Per member, since a date: leads made, first contacts, yeses, annonces put online, refusals and silences. */
export async function teamFigures(admin: Admin, sinceIso: string, only?: string): Promise<MemberFigures[]> {
  let q = admin
    .from("prospect_events")
    .select("actor_id, kind")
    .in("kind", [...FIGURE_KINDS])
    .gte("created_at", sinceIso)
    .not("actor_id", "is", null);
  if (only) q = q.eq("actor_id", only);
  const { data } = await q.limit(20_000);
  return countFigures((data ?? []) as { actor_id: string; kind: string }[]);
}

// ── « فسخ »: a lead taken off the board ─────────────────────────────────────

export type LeadDeletion =
  | { ok: true; listing: "deleted" | "failed" | null; account: "deleted" | "kept" | "failed" | null }
  | { ok: false; error: "wrong_step" | "listing_live" | "lead_delete_failed" };

/**
 * « فسخ » (the owner, 2026-12-24): the lead leaves the board.
 *
 * Not erased: its status becomes « deleted » (0240) and every screen leaves it
 * out, while its events stay, because the day's report and the daily message
 * cap count them. The number does not go on the « ne pas contacter » list: a
 * lead typed by mistake can be pasted again.
 *
 * After a yes there is more to undo. The draft annonce made in the owner's
 * account goes with its photos (never one that was ever public), and the
 * account itself goes when nothing else of it exists (dropsLeadAccount).
 */
export async function deleteLead(admin: Admin, lead: LeadRow, actorId: string): Promise<LeadDeletion> {
  if (!mayDeleteLead(lead.status)) return { ok: false, error: "wrong_step" };

  let reference: string | null = null;
  if (lead.listing_id) {
    const { data: listing } = await admin.from("listings").select("status, published_at, reference").eq("id", lead.listing_id).maybeSingle();
    if (listing && !mayDeleteLeadListing(listing as { status: string; published_at: string | null })) return { ok: false, error: "listing_live" };
    reference = (listing?.reference as string | null | undefined) ?? null;
  }

  // The lead lets go of the annonce and the account first: it points at both, with no cascade.
  // Written only while still not online, in case it went online since it was read.
  const { data: moved, error } = await admin
    .from("prospect_leads")
    .update({ status: "deleted", listing_id: null, seller_id: null, follow_up_at: null })
    .eq("id", lead.id)
    .not("status", "in", "(online,deleted)")
    .select("id");
  if (error) return { ok: false, error: "lead_delete_failed" };
  if (!moved || moved.length === 0) return { ok: false, error: "wrong_step" };

  let listing: "deleted" | "failed" | null = null;
  if (lead.listing_id) {
    const gone = await deleteListings(admin, [lead.listing_id]);
    listing = gone.error ? "failed" : "deleted";
    if (gone.error) pLog.error("lead delete: annonce left in place", { lead: lead.id, listing: lead.listing_id, error: String(gone.error) });
  }

  let account: "deleted" | "kept" | "failed" | null = null;
  if (lead.seller_id && listing !== "failed") {
    const sellerId = lead.seller_id;
    const count = (r: { count: number | null }) => r.count ?? 0;
    const head = { count: "exact" as const, head: true };
    const [user, profile, listings, otherLeads, requests, shops, memberships, payments] = await Promise.all([
      admin.auth.admin.getUserById(sellerId),
      admin.from("profiles").select("role").eq("id", sellerId).maybeSingle(),
      admin.from("listings").select("id", head).eq("seller_id", sellerId),
      admin.from("prospect_leads").select("id", head).eq("seller_id", sellerId),
      admin.from("property_requests").select("id", head).eq("user_id", sellerId),
      admin.from("shops").select("id", head).eq("owner_id", sellerId),
      admin.from("shop_members").select("user_id", head).eq("user_id", sellerId),
      admin.from("payments").select("id", head).eq("user_id", sellerId),
    ]);
    const readFailed = user.error || profile.error || [listings, otherLeads, requests, shops, memberships, payments].some((r) => r.error);
    const drop =
      !readFailed &&
      !!profile.data &&
      dropsLeadAccount({
        signedIn: !!user.data.user?.last_sign_in_at,
        isAdmin: profile.data.role === "admin",
        listings: count(listings),
        otherLeads: count(otherLeads),
        requests: count(requests),
        shops: count(shops),
        memberships: count(memberships),
        payments: count(payments),
      });
    if (!drop) account = "kept";
    else {
      const out = await deleteAccount(admin, sellerId, actorId);
      account = out.ok ? "deleted" : "failed";
      if (!out.ok) pLog.error("lead delete: account left in place", { lead: lead.id, seller: sellerId });
    }
  }

  const note = [lead.status, reference, account === "deleted" ? "account" : null].filter(Boolean).join(" · ");
  await addEvent(admin, lead.id, actorId, "deleted", { note });
  return { ok: true, listing, account };
}
