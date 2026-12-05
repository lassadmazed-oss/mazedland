import type { getServiceSupabase } from "@/lib/supabase/admin";
import { asDealType, type Furnished } from "@/lib/listings/deal";
import { loadSettings } from "@/lib/settings/server";
import { matchRequest, type MatchableListing, type MatchableRequest } from "./model";
import { parseZone } from "@/lib/geo/zone";
import { delegationCenter } from "@/lib/geo/places";

type Admin = NonNullable<ReturnType<typeof getServiceSupabase>>;

type RequestRow = {
  id: string;
  user_id: string;
  deal_type: string;
  category_ids: string[] | null;
  governorates: string[] | null;
  budget_min: number | string | null;
  budget_max: number | string | null;
  surface_min: number | string | null;
  rooms_min: number | null;
  furnished: string | null;
  move_in_by: string | null;
  zone?: unknown;
};

const n = (v: number | string | null) => (v == null ? null : Number(v));

/** A row as the pure matcher reads it (numerics arrive as strings). */
export function toMatchable(r: Omit<RequestRow, "id" | "user_id">): MatchableRequest {
  return {
    deal_type: asDealType(r.deal_type),
    category_ids: r.category_ids ?? [],
    governorates: r.governorates ?? [],
    budget_min: n(r.budget_min),
    budget_max: n(r.budget_max),
    surface_min: n(r.surface_min),
    rooms_min: r.rooms_min,
    furnished: (r.furnished as Furnished | null) ?? null,
    move_in_by: r.move_in_by,
    zone: parseZone(r.zone),
  };
}

/**
 * Tell the people whose demande a freshly published annonce answers (0168).
 *
 * Runs after `publishListing`, on every path that puts an annonce online. A
 * match is recorded once per (demande, annonce), so a renewal or a relist does
 * not send it again; a person with several matching demandes gets one
 * notification. The seller is never told about their own annonce. Never
 * throws: a failed alert must not undo a publication. With demandes switched
 * off in the console, nobody is told and no match is recorded.
 */
export async function notifyMatchingRequests(admin: Admin, listingId: string): Promise<number> {
  try {
    const settings = await loadSettings(admin);
    if (!settings.feature_requests) return 0;
    const { data: l } = await admin
      .from("listings")
      .select(
        "id, seller_id, title, deal_type, category_id, governorate, delegation, lat, lng, price, price_on_request, attributes, furnished, available_from",
      )
      .eq("id", listingId)
      .maybeSingle();
    if (!l) return 0;

    const { data: rows } = await admin
      .from("property_requests")
      .select(
        "id, user_id, deal_type, category_ids, governorates, budget_min, budget_max, surface_min, rooms_min, furnished, move_in_by, zone",
      )
      .eq("status", "active")
      .eq("alerts", true)
      .eq("deal_type", asDealType(l.deal_type))
      .gt("expires_at", new Date().toISOString())
      .neq("user_id", l.seller_id as string)
      .limit(1000);

    // Where it stands for a zone: the map's point (0212), or its délégation.
    const point =
      l.lat != null && l.lng != null
        ? { lat: Number(l.lat), lng: Number(l.lng) }
        : delegationCenter(l.governorate as string, l.delegation as string | null);
    const listing = { ...(l as unknown as MatchableListing), point } as MatchableListing & { id: string; title: string };
    const hits = ((rows ?? []) as RequestRow[])
      .map((r) => ({ r, m: matchRequest(listing, toMatchable(r)) }))
      .filter((x) => x.m.ok);
    if (hits.length === 0) return 0;

    // Only the rows that are new: ignoreDuplicates returns what it inserted.
    const { data: inserted } = await admin
      .from("matches")
      .upsert(
        hits.map(({ r, m }) => ({
          request_id: r.id,
          listing_id: listing.id,
          score: m.score,
          reasons: { met: m.met, unknown: m.unknown },
        })),
        { onConflict: "request_id,listing_id", ignoreDuplicates: true },
      )
      .select("request_id");
    const fresh = new Set(((inserted ?? []) as { request_id: string }[]).map((x) => x.request_id));
    // One notice per person for this annonce, under the first of their demandes it answers.
    const byUser = new Map<string, string>();
    for (const h of hits) if (fresh.has(h.r.id) && !byUser.has(h.r.user_id)) byUser.set(h.r.user_id, h.r.id);

    // The first `requests_match_alerts_per_day` annonces of the day each get a notice;
    // the next ones update the day's last one with a count (0235): one person got 125 in a day.
    const perDay = settings.requests_match_alerts_per_day;
    for (const [userId, requestId] of byUser) {
      await admin
        .rpc("notify_request_match", {
          p_user_id: userId,
          p_request_id: requestId,
          p_listing_id: listing.id,
          p_title: listing.title,
          p_per_day: perDay,
        })
        .then(() => {}, () => {});
    }
    return byUser.size;
  } catch {
    return 0;
  }
}
