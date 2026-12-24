import type { getServiceSupabase } from "@/lib/supabase/admin";
import { canOpen, type AdminScopes } from "@/lib/admin/sections";

type Admin = NonNullable<ReturnType<typeof getServiceSupabase>>;

export type PhoneAccount = {
  id: string;
  full_name: string | null;
  phone: string | null;
  role: string;
  created_at: string;
  banned_at: string | null;
  deleted_at: string | null;
};

export type PhoneShop = { id: string; name: string; kind: string; status: string; phone: string | null; governorate: string | null };

export type PhoneListing = {
  id: string;
  reference: string | null;
  title: string;
  status: string;
  deal_type: string | null;
  price: number | null;
  price_on_request: boolean | null;
  governorate: string | null;
  delegation: string | null;
  published_at: string | null;
  created_at: string;
  expires_at: string | null;
  view_count: number | null;
  contact_reveal_count: number | null;
  seller_id: string;
  contact_phone: string | null;
};

export type PhoneLead = {
  id: string;
  status: string;
  created_at: string;
  poster_name: string | null;
  listing_id: string | null;
  member: string | null;
  /** Whether this viewer may open the lead (a member given Prospection alone opens their own: loadOwnLead). */
  canOpen: boolean;
};

export type PhoneCard = {
  accounts: PhoneAccount[];
  shops: PhoneShop[];
  /** Null when this member may open neither the annonces nor Prospection. */
  listings: PhoneListing[] | null;
  /** Whether this member may open an annonce's panel (« Vendu », « Archiver »…): the annonces section. */
  canActOnListings: boolean;
  /** Null when this member may not open Prospection. Every lead of the number, whoever made it. */
  leads: PhoneLead[] | null;
  /** On Prospection's « ne pas contacter » list. */
  doNotContact: boolean;
};

const LISTING_COLUMNS =
  "id, reference, title, status, deal_type, price, price_on_request, governorate, delegation, published_at, created_at, expires_at, view_count, contact_reveal_count, seller_id, contact_phone";

/**
 * Everything the site knows under one phone number (`key` from phoneKey): the
 * accounts, their agence, every annonce of theirs in any status plus the ones
 * that only write the number as their contact, and the Prospection leads.
 * Each part only for a member who may open its section, as the console search.
 */
export async function loadPhoneCard(admin: Admin, key: string, viewer: { scopes: AdminScopes; userId: string }): Promise<PhoneCard> {
  const like = `%${key}%`;
  const { data: accountRows } = await admin
    .from("profiles")
    .select("id, full_name, phone, role, created_at, banned_at, deleted_at")
    .ilike("phone", like)
    .order("created_at", { ascending: true })
    .limit(10);
  const accounts = (accountRows ?? []) as PhoneAccount[];
  const ids = accounts.map((a) => a.id);

  // The team that calls the owners sees what a number has too (2026-12-02, the owner:
  // « a search button for the admin and for the team »), read only: the panel's
  // actions stay with the annonces section.
  const canActOnListings = canOpen(viewer.scopes, "annonces");
  const showLeads = canOpen(viewer.scopes, "prospection");
  const showListings = canActOnListings || showLeads;
  const [shopsByPhone, shopsOwned, bySeller, byContact, leadRows, dnc] = await Promise.all([
    admin.from("shops").select("id, name, kind, status, phone, governorate").ilike("phone", like).limit(10),
    ids.length ? admin.from("shops").select("id, name, kind, status, phone, governorate").in("owner_id", ids).limit(10) : Promise.resolve({ data: [] }),
    showListings && ids.length
      ? admin.from("listings").select(LISTING_COLUMNS).in("seller_id", ids).order("created_at", { ascending: false }).limit(500)
      : Promise.resolve({ data: [] }),
    showListings
      ? admin.from("listings").select(LISTING_COLUMNS).ilike("contact_phone", like).order("created_at", { ascending: false }).limit(500)
      : Promise.resolve({ data: [] }),
    showLeads
      ? (() => {
          // Every lead of the number, whoever made it (the owner, 2026-12-02): so that two
          // members do not call the same owner twice. Opening one stays per member below.
          return admin
            .from("prospect_leads")
            .select("id, status, created_at, poster_name, listing_id, created_by")
            .ilike("phone", like)
            .neq("status", "deleted")
            .order("created_at", { ascending: false })
            .limit(50);
        })()
      : Promise.resolve({ data: [] }),
    showLeads ? admin.from("prospect_dnc").select("phone", { count: "exact", head: true }).ilike("phone", like) : Promise.resolve({ count: 0 }),
  ]);

  const shops = new Map<string, PhoneShop>();
  for (const s of [...((shopsByPhone.data ?? []) as PhoneShop[]), ...((shopsOwned.data ?? []) as PhoneShop[])]) shops.set(s.id, s);

  let listings: PhoneListing[] | null = null;
  if (showListings) {
    const byId = new Map<string, PhoneListing>();
    for (const l of [...((bySeller.data ?? []) as PhoneListing[]), ...((byContact.data ?? []) as PhoneListing[])]) byId.set(l.id, l);
    listings = [...byId.values()];
  }

  let leads: PhoneLead[] | null = null;
  if (showLeads) {
    const rows = (leadRows.data ?? []) as (Omit<PhoneLead, "member"> & { created_by: string | null })[];
    const members = [...new Set(rows.map((r) => r.created_by).filter((v): v is string => !!v))];
    const names = new Map<string, string>();
    if (members.length) {
      const { data } = await admin.from("profiles").select("id, full_name").in("id", members);
      for (const p of data ?? []) names.set(p.id as string, (p.full_name as string | null) ?? "");
    }
    leads = rows.map(({ created_by, ...r }) => ({
      ...r,
      member: created_by ? names.get(created_by) || null : null,
      canOpen: viewer.scopes === null || created_by === viewer.userId,
    }));
  }

  return {
    accounts,
    shops: [...shops.values()],
    listings,
    canActOnListings,
    leads,
    doNotContact: ((dnc as { count?: number | null }).count ?? 0) > 0,
  };
}
