import type { Metadata } from "next";
import { Fragment, Suspense } from "react";
// The filter forms navigate inside the app (2026-11-25): a plain GET form
// reloaded the whole site — every script and every text — for each budget,
// filter or search. Without JavaScript it is still a plain GET form.
import Form from "next/form";
import { Link } from "@/i18n/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { getServiceSupabase } from "@/lib/supabase/admin";
import { AnnonceCard } from "@/components/listing/AnnonceCard";
import { formatNumber, formatTND } from "@/lib/utils";
import { searchTokens } from "@/lib/search";
import { PRICE_BUCKETS, RENT_BUCKETS, TYPE_TO_CATEGORY, findCategory } from "@/lib/catalog/browse";
import { categoryLabel } from "@/lib/i18n";
import { TUNISIAN_GOVERNORATES, governorateLabel } from "@/lib/tunisia";
import { canonicalDelegation, delegationLabel } from "@/lib/delegations";
import {
  ArrowUpDown,
  BarChart3,
  BellRing,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  List,
  Map as MapIcon,
  Search,
  SearchX,
  SlidersHorizontal,
  Wallet,
  X,
} from "lucide-react";
import { FURNISHED, isoDay, type Furnished } from "@/lib/listings/deal";
import { redirect } from "next/navigation";
import { catalogueRedirect, pastEndRedirect } from "@/lib/catalog/redirects";
import { pageNumber, pageNumbers } from "@/lib/paging";
import { Sparkles } from "lucide-react";
import { getSettings } from "@/lib/settings/server";
import { usableRange } from "@/lib/range";
import { BudgetFields } from "./BudgetFields";
import { AdBanners, slotBanners } from "@/components/ads/AdSlot";
import { VoiceSearchButton } from "@/components/search/VoiceSearchButton";
import { jsonLdSafe } from "@/lib/jsonld";
import { absoluteUrl } from "@/lib/siteUrl";
import { breadcrumbLd, catalogueIndexing, itemListLd, pageAlternates } from "@/lib/seo";
import { TrackEvent } from "@/components/analytics/TrackEvent";
import { Impressions } from "@/components/analytics/Impressions";
import { FeaturedAgencies } from "@/components/agency/FeaturedAgencies";
import { GuidesStrip } from "@/components/guides/GuidesStrip";
import { catalogueCategories, featuredShops, landingCount, publishedDelegations, publishedGovernorates } from "@/lib/catalog/shared";
import { reactiveRules } from "@/lib/pro/reactivity";
import { cleanSearchTerm } from "@/lib/analytics/ga";
import { governorateSlug } from "@/lib/market/stats";
import { Optional } from "@/components/ui/Optional";
import { CatalogueMap } from "@/components/map/CatalogueMap";
import { DemandeCard, DemandeLine } from "@/components/requests/DemandeCta";
import type { DemandeVia } from "@/lib/requests/prefill";
import type { MapPoint } from "@/lib/geo/mapPoints";
import { approximatePoint } from "@/lib/geo/approximate";
import { GOVERNORATE_CENTER } from "@/lib/geo/location";
import { parseZone, zoneParam } from "@/lib/geo/zone";
import { coverPhoto } from "@/lib/listingCover";
import { annoncePhotoUrl } from "@/lib/imageUrl";

export const dynamic = "force-dynamic";

/**
 * Annonces — the fixed-price catalogue: a price is shown and the buyer
 * telephones the seller.
 *
 * It reads `listings` (0146). Filters are the deal (sale or rent, 0166),
 * category, governorate, keyword, a price range, a minimum surface and number
 * of rooms, and for a rental whether it is furnished and when it is free; the page is written
 * against the shared design tokens, so it takes whichever palette the site
 * defines.
 *
 * PAGINATION. This used to `.limit(60)` and print `rows.length` as the total.
 * Harmless at a dozen annonces, and two bugs the day there are sixty-one: the
 * count under-reports, and everything past the 60th is unreachable because
 * nothing links to it.
 *
 * THE LOOK (2026-10-31 redesign). One toolbar — buy or rent, the types, the
 * places, and three menus for the budget, the other filters and the order —
 * over a grid of the same card the home page uses. On a phone the toolbar
 * folds behind one row that says what is set, and the grid is one column of
 * big photos (or two: `catalogue_phone_columns` in the console). Every menu
 * is a <details> with a GET form or plain links inside: it opens, applies and
 * clears before any JavaScript has run.
 */

/**
 * A repeated query parameter (?q=a&q=b) arrives as an array, and every read
 * below assumes a string — that pair used to crash the page.
 */
function firstValues(
  sp: Record<string, string | string[] | undefined>,
): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(sp)) out[k] = Array.isArray(v) ? v[0] : v;
  // The auction-era explore page filtered by property TYPE: /properties?types=villa.
  // Those links are in e-mails, SMS and Google's index; next.config redirects
  // the path here and keeps the query, but this page filters by category, so
  // the type was dropped and every one of them opened the whole catalogue.
  if (!out.cat && out.types) {
    const slug = TYPE_TO_CATEGORY[out.types];
    if (slug) out.cat = slug;
  }
  return out;
}

/** ?deal=sale | rent narrows to one deal; anything else shows both. */
function dealOf(v: string | undefined): "sale" | "rent" | null {
  return v === "sale" || v === "rent" ? v : null;
}

/** The deal tabs, in order; the text is `catalogue.deal.<key>`. */
const DEALS = ["all", "sale", "rent"] as const;

/** "Surface" sorts in JS (the area lives in jsonb), over at most this many. */
const SURFACE_SORT_WINDOW = 500;

type Row = {
  id: string;
  title: string;
  price: number | null;
  price_on_request: boolean;
  negotiable: boolean;
  governorate: string;
  delegation: string | null;
  attributes: Record<string, unknown> | null;
  published_at: string | null;
  deal_type: string | null;
  availability: string | null;
  available_from: string | null;
  shop_id?: string | null;
  promo_top_listed?: boolean | null;
  category:
    | { label_fr: string; label_ar: string | null; kind: string }
    | { label_fr: string; label_ar: string | null; kind: string }[]
    | null;
  photos: { storage_path: string; sort_order: number }[] | null;
};

type Cat = {
  id: string;
  slug: string;
  label_fr: string;
  label_ar: string | null;
  kind: string;
  parent_id: string | null;
};

/** Sort keys; the chip text is `catalogue.sort.<key>`. */
// « popular »: the most seen first — where the home page's « Les plus vus » leads.
const SORTS = ["recent", "popular", "cheap", "value", "dear", "big"] as const;

/** Surface is the one number every property is compared on. */
function surfaceOf(a: Record<string, unknown> | null): number | null {
  const v = (a ?? {}).area_sqm;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** A filter chip: ink when it is the one set, a quiet ring otherwise. */
function chip(on: boolean, size: "md" | "sm" = "md"): string {
  return (
    `inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-bold transition ${
      size === "md" ? "h-9 px-3.5 text-[12.5px]" : "h-8 px-3 text-[12px]"
    } ` +
    (on
      ? "bg-foreground text-[var(--background)]"
      : "bg-surface text-muted ring-1 ring-border hover:text-foreground hover:ring-foreground/40")
  );
}

/** A toolbar menu's button (the <summary> of a <details>). */
const MENU_BUTTON =
  "tap-target inline-flex h-10 cursor-pointer list-none items-center gap-1.5 whitespace-nowrap rounded-full bg-surface px-3.5 text-[12.5px] font-bold text-foreground ring-1 ring-border transition hover:ring-foreground/40 [&::-webkit-details-marker]:hidden";

// The tab title follows the filters. Every catalogue view used to carry the
// site's home title, so "Terrains à Sfax" and the unfiltered page were the
// same line in a browser tab, a bookmark and a search result.
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const [{ locale }, rawSp] = await Promise.all([params, searchParams]);
  const sp = firstValues(rawSp);
  const t = await getTranslations({ locale, namespace: "catalogue" });
  const admin = getServiceSupabase();
  // The categories, once: the title reads the one asked by its slug, the
  // redirects below need the live ones — what the page filters on. Both from
  // the copies kept between requests (src/lib/catalog/shared.ts), in parallel.
  const [settings, allCats] = await Promise.all([getSettings(), catalogueCategories()]);
  const leaves = allCats.filter((c) => c.is_active && c.parent_id);

  // Where this address goes instead — the search box's marker, a search typed
  // the way people talk, a category named by its id — settled here, which
  // Next waits for before the first byte (src/lib/catalog/redirects.ts). From
  // the page body, under the streamed loading shell, the same redirect()
  // arrived as a 200 with a one-second meta refresh.
  const flags = { arabicRedirect: settings.feature_arabic_redirect, naturalSearch: settings.feature_natural_search };
  const target = catalogueRedirect(sp, locale, flags, leaves);
  if (target) redirect(target);

  const deal = dealOf(sp.deal);
  let what = t(deal === "rent" ? "metaTitleRent" : deal === "sale" ? "metaTitleSale" : "metaTitleDefault");
  let categoryId: string | null = null;
  if (sp.cat) {
    const data = allCats.find((c) => c.slug === sp.cat) ?? null;
    if (data?.label_fr) what = categoryLabel(data, locale);
    categoryId = data?.id ?? null;
  }
  const gov = sp.gov?.trim();
  const title = gov
    ? t("metaTitleIn", { what, governorate: governorateLabel(gov, locale) })
    : t("metaTitleTunisia", { what });

  // A city, a type, sale or rent are landing pages; a keyword, a budget or a
  // sort narrows one into a results page — followed, not indexed, pointing at
  // the landing page as its canonical (src/lib/seo.ts).
  const { query, index } = catalogueIndexing(sp);
  // How many annonces it holds, for the snippet; an empty landing page stays out.
  let count: number | null = null;
  if (admin && !(sp.cat && !categoryId)) {
    // Kept two minutes between requests (src/lib/catalog/shared.ts): Next waits
    // for this before the first byte, and it only words the description.
    const del = gov ? canonicalDelegation(gov, sp.del) : null;
    count = await landingCount({ deal, categoryId, governorate: gov ?? null, delegation: del });
    // A page past the last one is not an address of its own: it goes to the
    // first page, which is what the body shows for it anyway. Only where this
    // count is the page's — a landing page, filtered on the same category.
    if (index && count !== null && (findCategory(sp.cat, leaves)?.id ?? null) === categoryId) {
      const past = pastEndRedirect(sp, locale, pageNumber(sp.page), count, settings.catalogue_page_size);
      if (past) redirect(past);
    }
  } else if (sp.cat && !categoryId) {
    count = 0;
  }
  const place = title.replace(/ — Mazed Immo$/, "");
  const description = count === null ? t("metaDescriptionAny", { title: place }) : t("metaDescription", { count, title: place });
  return {
    title,
    description,
    alternates: pageAlternates(locale, "/annonces", query),
    ...(!index || count === 0 ? { robots: { index: false, follow: true } } : {}),
    // `openGraph` replaces the layout's block: the share image and site name are restated.
    openGraph: {
      type: "website",
      siteName: "Mazed Immo",
      title,
      description,
      url: `/${locale}/annonces${query ? `?${query}` : ""}`,
      images: [{ url: "/og.png", width: 1200, height: 630, alt: title }],
    },
  };
}

export default async function AnnoncesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = firstValues(await searchParams);
  const locale = await getLocale();
  const t = await getTranslations("catalogue");
  const admin = getServiceSupabase();
  const settings = await getSettings();
  // A délégation of the chosen governorate (src/lib/delegations.ts), in its
  // stored spelling; anything else is no filter.
  const del = sp.gov ? canonicalDelegation(sp.gov, sp.del) : null;
  // Annonces per page (/admin/settings → Publication).
  const pageSize = settings.catalogue_page_size;
  // One column of big photos on a phone, or two (the console's choice).
  const phoneCols = settings.catalogue_phone_columns === 2 ? "grid-cols-2" : "grid-cols-1";

  const sort = (SORTS.find((s) => s === sp.sort) ?? "recent") as string;
  const deal = dealOf(sp.deal);
  // A rent is a monthly figure: its brackets are in hundreds, not thousands.
  const buckets = deal === "rent" ? RENT_BUCKETS : PRICE_BUCKETS;

  // Price range, in TND. `min_price` / `max_price` are the names the home
  // page's price tiles sent before they pointed here; they are still read so a
  // shared or bookmarked link filters instead of silently showing everything.
  const positive = (v: string | undefined) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const minAsked = positive(sp.min ?? sp.min_price);
  const maxAsked = positive(sp.max ?? sp.max_price);
  // A minimum above the maximum matches nothing: it is not applied, and the
  // budget opens on the two numbers with the reason (src/lib/range.ts),
  // instead of « 0 bien » under a chip reading « 500 000 – 100 000 TND ».
  const { min, max, inverted: priceInverted } = usableRange(minAsked, maxAsked);
  // With a budget, keep the annonces « Prix sur demande » too (a demande's link, 0222).
  const withOnRequest = sp.por === "1";
  // « Plus de filtres ». Surface and rooms live in `attributes`, which the
  // wizard requires for every category that has them, so a hard minimum loses
  // nothing. Furnished and the date only mean something for a rental.
  const surface = positive(sp.surface);
  const roomsMin = (() => {
    const n = Math.floor(Number(sp.rooms));
    return n >= 1 && n <= 10 ? n : null;
  })();
  const furnished: Furnished | null =
    deal === "rent" && (FURNISHED as readonly string[]).includes(sp.furnished ?? "")
      ? (sp.furnished as Furnished)
      : null;
  const availBy = deal === "rent" ? isoDay(sp.avail) : null;
  const moreActive = Boolean(surface || roomsMin || furnished || availBy);
  const requestedPage = pageNumber(sp.page);
  // « Carte » (?vue=carte, 0212): the same search, on a map instead of pages.
  const mapView = settings.feature_catalogue_map && sp.vue === "carte";
  // A zone drawn on the map (0213): the map keeps to it; the pages ignore it.
  const zone = mapView ? parseZone(sp.zone) : null;

  if (!admin) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-10">
        <p className="text-[13px] text-muted">{t("unavailable")}</p>
      </main>
    );
  }

  // What the page shows beside its results starts now, all at once, and is
  // read from the copies kept between requests (src/lib/catalog/shared.ts):
  // these used to run one after another after the search (2026-11-25).
  const govsP = publishedGovernorates();
  // The banner across the grid, read beside the search rather than after it.
  const adsP = slotBanners("catalogue");
  const delsP = sp.gov ? publishedDelegations(sp.gov) : Promise.resolve([] as string[]);
  // « Agences recommandées »: the first page only, narrowed to the governorate
  // when one is chosen (no agence there, no strip).
  const featuredP =
    settings.feature_agency_strip && requestedPage === 1
      ? featuredShops({
          minQuota: settings.agency_strip_min_quota,
          max: settings.agency_strip_max,
          governorate: sp.gov ?? null,
          reactive: settings.feature_agency_reactive
            ? { rules: reactiveRules(settings), first: settings.agency_strip_reactive_first }
            : null,
        })
      : Promise.resolve([]);

  const cats = (await catalogueCategories()).filter((c) => c.is_active) as Cat[];
  const leaves = cats.filter((c) => c.parent_id);
  // The search box's marker, a search typed the way people talk, a category
  // named by its id: settled in generateMetadata before the first byte
  // (src/lib/catalog/redirects.ts). Decided again here only so the address
  // still moves if that ever stops running first — then as it used to, a 200
  // with a meta refresh.
  const target = catalogueRedirect(
    sp,
    locale,
    { arabicRedirect: settings.feature_arabic_redirect, naturalSearch: settings.feature_natural_search },
    leaves,
  );
  if (target) redirect(target);
  const active = findCategory(sp.cat, leaves);

  // A demande with several types or governorates (src/lib/requests/model.ts)
  // opens here with all of them: `cats` and `govs` are lists, used only
  // while no single one is chosen (2026-10-27 audit: they were dropped).
  const multiCats = !active && sp.cats
    ? sp.cats.split(",").map((s) => findCategory(s.trim(), leaves)).filter((c): c is Cat => !!c)
    : [];
  const multiGovs = !sp.gov && sp.govs
    ? sp.govs.split(",").map((g) => g.trim()).filter((g) => (TUNISIAN_GOVERNORATES as readonly string[]).includes(g))
    : [];

  // The search, for any columns: the pages below and, with ?vue=carte, the map.
  const filtered = (columns: string, options?: { count: "exact" }) => {
    let f = admin.from("listings").select(columns, options).eq("status", "published");
    if (deal) f = f.eq("deal_type", deal);
    if (active) f = f.eq("category_id", active.id);
    else if (multiCats.length) f = f.in("category_id", multiCats.map((c) => c.id));
    if (sp.gov) f = f.eq("governorate", sp.gov);
    else if (multiGovs.length) f = f.in("governorate", multiGovs);
    if (del) f = f.eq("delegation", del);
    // One ILIKE per word, against the accent-folded column: every word has to
    // appear, in any order. See searchTokens.
    for (const token of searchTokens(sp.q)) f = f.ilike("search_text", `%${token}%`);
    if (min || max) {
      // `por=1`, from a demande's « Voir les annonces » (0222): the annonces
      // « sur demande » it matched stay in, their budget being unknown, not out.
      const bounds = [min ? `price.gte.${min}` : null, max ? `price.lte.${max}` : null].filter((b): b is string => !!b);
      if (withOnRequest) f = f.or(`price_on_request.eq.true,${bounds.length === 1 ? bounds[0] : `and(${bounds.join(",")})`}`);
      else {
        if (min) f = f.gte("price", min);
        if (max) f = f.lte("price", max);
      }
    }
    // jsonb numbers compare as numbers through the arrow operator.
    if (surface) f = f.gte("attributes->area_sqm", surface);
    if (roomsMin) f = f.gte("attributes->rooms", roomsMin);
    if (furnished) f = f.eq("furnished", furnished);
    // Free by that date — or the owner did not say: those stay in, flagged on
    // the card as not confirmed rather than silently dropped or silently passed.
    if (availBy) f = f.or(`available_from.is.null,available_from.lte.${availBy}`);
    return f;
  };

  const cardColumns = `id, title, price, price_on_request, negotiable, governorate, delegation, attributes, published_at,
     deal_type, availability, available_from, shop_id,
     category:categories (label_fr, label_ar, kind),
     promo_top_listed,
     photos:listing_photos (storage_path, sort_order)`;
  let q = filtered(cardColumns, { count: "exact" });

  // The default order (2026-11-28, the owner: « each new annonce shows first »):
  // newest first, and the « Top de la recherche » annonces (0156, sold or granted;
  // the expiry job clears the flag when the period ends) in a strip of their own
  // above the list, on the first page. With catalogue_top_strip off they lead the
  // list itself, as before.
  const topStrip = settings.catalogue_top_strip && sort === "recent" && !mapView;
  const topRowsP: Promise<Row[]> =
    topStrip && requestedPage === 1
      ? Promise.resolve(
          filtered(cardColumns)
            .eq("promo_top_listed", true)
            .order("published_at", { ascending: false })
            .order("id", { ascending: true })
            .limit(settings.catalogue_top_strip_max),
        ).then(({ data }) => (data ?? []) as unknown as Row[])
      : Promise.resolve([]);

  if (sort === "popular") q = q.order("view_count", { ascending: false, nullsFirst: false });
  else if (sort === "cheap") q = q.order("price", { ascending: true, nullsFirst: false });
  else if (sort === "dear") q = q.order("price", { ascending: false, nullsFirst: false });
  else if (settings.catalogue_top_strip) q = q.order("published_at", { ascending: false });
  else q = q.order("promo_top_listed", { ascending: false }).order("published_at", { ascending: false });
  // A unique last key. Bulk approval stamps a whole batch with the same
  // published_at and prices tie, so without it the order was undefined between
  // pages: one annonce could show up on both, another on neither.
  q = q.order("id", { ascending: true });

  let rows: Row[];
  let total: number;
  let page = requestedPage;

  if (sort === "big" || sort === "value") {
    // Surface lives in the jsonb, so it is sorted here rather than in SQL — at
    // catalogue size that is cheaper than an expression index nothing else
    // uses. The whole (bounded) set is sorted first and THEN paged; sorting one
    // page at a time would put the largest bien of page 2 below the smallest of
    // page 1.
    //
    // « value » is the price per m², cheapest first — the order of the home's
    // « Bonnes affaires », which « Tout voir » now keeps (2026-10-27 audit). An
    // annonce without a price or a surface cannot answer it and comes after.
    const { data, count } = await q.limit(SURFACE_SORT_WINDOW);
    const perSqm = (r: Row) => {
      const area = surfaceOf(r.attributes);
      const price = Number(r.price);
      return area && price > 0 && !r.price_on_request ? price / area : null;
    };
    const all = ((data ?? []) as unknown as Row[])
      .slice()
      .sort((a, b) => {
        if (sort === "big") return (surfaceOf(b.attributes) ?? 0) - (surfaceOf(a.attributes) ?? 0);
        const pa = perSqm(a);
        const pb = perSqm(b);
        return pa === null ? (pb === null ? 0 : 1) : pb === null ? -1 : pa - pb;
      });
    total = count ?? all.length;
    page = Math.min(page, Math.max(1, Math.ceil(all.length / pageSize)));
    rows = all.slice((page - 1) * pageSize, page * pageSize);
  } else {
    const from = (page - 1) * pageSize;
    let res = await q.range(from, from + pageSize - 1);
    // A page past the end — a stale bookmark, an indexed link, or annonces that
    // have expired since — makes PostgREST refuse the range. `count` then came
    // back null, so the page printed "0 bien" with no pager to escape with.
    if (res.error && page > 1) {
      page = 1;
      res = await q.range(0, pageSize - 1);
    }
    rows = (res.data ?? []) as unknown as Row[];
    total = res.count ?? rows.length;
  }
  const lastPage = Math.max(1, Math.ceil(total / pageSize));

  // ── The map's points (?vue=carte) ─────────────────────────────────────────
  // At its public point an annonce with a pin; one without, in the quartier its
  // address names, else its délégation, else its governorate
  // (map_show_without_pin, src/lib/geo/approximate.ts), drawn as a zone; the
  // rest are counted, not placed. The address only places the point: it does
  // not go to the browser.
  let mapPoints: MapPoint[] = [];
  let unplaced = 0;
  if (mapView && total > 0) {
    type MapRow = {
      id: string; title: string; price: number | null; price_on_request: boolean; deal_type: string | null;
      governorate: string; delegation: string | null; address: string | null; lat: number | string | null; lng: number | string | null;
      photos: { storage_path: string; sort_order: number; is_cover?: boolean | null }[] | null;
    };
    const { data: mapRows } = await filtered(
      "id, title, price, price_on_request, deal_type, governorate, delegation, address, lat, lng, photos:listing_photos (storage_path, sort_order, is_cover)",
    )
      .order("published_at", { ascending: false })
      .limit(settings.catalogue_map_max);
    for (const r of (mapRows ?? []) as unknown as MapRow[]) {
      const pinned = r.lat != null && r.lng != null ? { lat: Number(r.lat), lng: Number(r.lng) } : null;
      const at = pinned ?? (settings.map_show_without_pin ? approximatePoint(r.governorate, r.delegation, r.id, r.address) : null);
      if (!at) {
        unplaced += 1;
        continue;
      }
      const cover = coverPhoto(r.photos);
      mapPoints.push({
        id: r.id,
        title: r.title,
        price: r.price_on_request ? null : r.price,
        deal: r.deal_type === "rent" ? "rent" : "sale",
        place: [governorateLabel(r.governorate, locale), r.delegation ? delegationLabel(canonicalDelegation(r.governorate, r.delegation) ?? r.delegation, locale) : null].filter(Boolean).join(" · "),
        photo: cover ? annoncePhotoUrl(cover.storage_path, 240, 70) : null,
        zone: !pinned,
        ...at,
      });
    }
    unplaced += Math.max(0, total - (mapRows?.length ?? 0));
    mapPoints = mapPoints.slice(0, settings.catalogue_map_max);
  }
  // A search for one governorate opens on it; otherwise around its points.
  const mapStart = sp.gov && GOVERNORATE_CENTER[sp.gov] ? { center: GOVERNORATE_CENTER[sp.gov], zoom: 10.5 } : null;

  const [govs, delRows, featuredRows, adBanners, topRowsAll] = await Promise.all([govsP, delsP, featuredP, adsP, topRowsP]);
  // A page past the end falls back to page 1, which has the strip too.
  const featured = page === 1 ? featuredRows : [];
  const topRows = page === 1 ? topRowsAll : [];
  const topStripShown = topRows.length > 0 && rows.length > 0;

  // The chosen governorate's délégations that have annonces online, in the
  // reader's alphabet — plus the one asked, even with nothing left in it.
  const dels: string[] = [];
  if (sp.gov) {
    const found = new Set(delRows.map((d) => canonicalDelegation(sp.gov, d)).filter((d): d is string => !!d));
    if (del) found.add(del);
    dels.push(...[...found].sort((a, b) => delegationLabel(a, locale).localeCompare(delegationLabel(b, locale), locale)));
  }

  // What the Budget menu reads when it is closed — the whole state of the
  // filter in one line, so it does not have to be opened to be understood.
  const priceLabel =
    min && max
      ? t("priceBetween", { min: formatTND(min, locale), max: formatTND(max, locale) })
      : min
        ? t("priceFrom", { min: formatTND(min, locale) })
        : max
          ? t("priceUpTo", { max: formatTND(max, locale) })
          : null;

  // « Plus de filtres » closed, in one line.
  const moreChips = [
    surface ? t("surfaceChip", { area: formatNumber(surface, locale) }) : null,
    roomsMin ? t("roomsChip", { count: roomsMin }) : null,
    furnished ? t(`furnished.${furnished}`) : null,
    availBy ? t("availChip", { date: availBy.split("-").reverse().join("/") }) : null,
  ].filter((x): x is string => Boolean(x));

  // The phone's « Filtrer » row: everything the folded panel has set — a
  // budget to correct first, where the truncation cannot hide it.
  const filterSummary = [
    priceInverted ? t("filtersBudgetToFix") : null,
    active ? categoryLabel(active, locale) : null,
    multiCats.length ? multiCats.map((c) => categoryLabel(c, locale)).join(" · ") : null,
    sp.gov ? governorateLabel(sp.gov, locale) : null,
    multiGovs.length ? multiGovs.map((g) => governorateLabel(g, locale)).join(" · ") : null,
    del ? delegationLabel(del, locale) : null,
    priceLabel,
    ...moreChips,
  ].filter((x): x is string => Boolean(x));

  const qs = (next: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    // `page` is deliberately absent from the defaults: changing any filter
    // returns to page 1, and only the pager passes a page explicitly.
    const merged = {
      deal: deal ?? undefined, cat: sp.cat, gov: sp.gov, del: del ?? undefined, sort: sp.sort, q: sp.q,
      cats: multiCats.length ? multiCats.map((c) => c.slug).join(",") : undefined,
      govs: multiGovs.length ? multiGovs.join(",") : undefined,
      min: min ? String(min) : undefined, max: max ? String(max) : undefined,
      surface: surface ? String(surface) : undefined,
      rooms: roomsMin ? String(roomsMin) : undefined,
      furnished: furnished ?? undefined,
      avail: availBy ?? undefined,
      vue: mapView ? "carte" : undefined,
      zone: zone ? zoneParam(zone) : undefined,
      ...next,
    };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return `/annonces${s ? `?${s}` : ""}`;
  };

  // The h1 a crawler reads: the landing page this is, as its <title> says it
  // (« Appartements à Sfax »), not one heading for every city and type.
  const headingWhat = active
    ? categoryLabel(active, locale)
    : t(deal === "rent" ? "metaTitleRent" : deal === "sale" ? "metaTitleSale" : "metaTitleDefault");
  const landingHeading = (
    sp.gov
      ? t("metaTitleIn", { what: headingWhat, governorate: governorateLabel(sp.gov, locale) })
      : t("metaTitleTunisia", { what: headingWhat })
  ).replace(/ — Mazed Immo$/, "");

  // What a crawler reads besides the cards: where this page sits, and the
  // annonces it lists, in order.
  const crumbs = [
    { name: t("crumbHome"), url: absoluteUrl(`/${locale}`) },
    { name: t("breadcrumb"), url: absoluteUrl(`/${locale}/annonces`) },
    ...(sp.gov ? [{ name: governorateLabel(sp.gov, locale), url: absoluteUrl(`/${locale}/annonces?gov=${encodeURIComponent(sp.gov)}`) }] : []),
    ...(active && sp.gov
      ? [{ name: categoryLabel(active, locale), url: absoluteUrl(`/${locale}/annonces?cat=${encodeURIComponent(active.slug)}&gov=${encodeURIComponent(sp.gov)}`) }]
      : active
        ? [{ name: categoryLabel(active, locale), url: absoluteUrl(`/${locale}/annonces?cat=${encodeURIComponent(active.slug)}`) }]
        : []),
  ];

  // The filters set, by name, for the count of which ones people use.
  const activeFilters = (
    [
      ["deal", deal], ["cat", sp.cat || (multiCats.length ? "cats" : undefined)], ["gov", sp.gov || (multiGovs.length ? "govs" : undefined)],
      ["del", del], ["min", min], ["max", max], ["surface", surface], ["rooms", roomsMin], ["furnished", furnished], ["avail", availBy],
    ] as const
  )
    .filter(([, v]) => Boolean(v))
    .map(([k]) => k);

  // The filters every GET form carries along, so applying one keeps the others.
  const carried = (omit: string[] = []) => {
    const all: [string, string | undefined][] = [
      ["deal", deal ?? undefined], ["cat", sp.cat], ["gov", sp.gov],
      ["cats", multiCats.length ? multiCats.map((c) => c.slug).join(",") : undefined],
      ["govs", multiGovs.length ? multiGovs.join(",") : undefined],
      ["del", del ?? undefined], ["sort", sp.sort], ["q", sp.q],
      ["min", min ? String(min) : undefined], ["max", max ? String(max) : undefined],
      ["por", withOnRequest ? "1" : undefined],
      ["surface", surface ? String(surface) : undefined], ["rooms", roomsMin ? String(roomsMin) : undefined],
      ["furnished", furnished ?? undefined], ["avail", availBy ?? undefined],
      ["vue", mapView ? "carte" : undefined],
      ["zone", zone ? zoneParam(zone) : undefined],
    ];
    return all
      .filter(([k, v]) => v && !omit.includes(k))
      .map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  };

  // ── The three menus. Each is written once and placed twice: as a popover
  //    in the desktop toolbar, as an accordion in the phone's folded panel. ──
  const sortMenu = (where: "phone" | "desktop") => (
    <details key={`sort-${where}-${sort}`} className="relative">
      <summary className={MENU_BUTTON} aria-label={t("sortBy")}>
        <ArrowUpDown className="size-4 text-muted" strokeWidth={2} aria-hidden />
        <span className="hidden sm:inline">{t("sortBy")} ·</span> {t(`sort.${sort}`)}
        <ChevronDown className="size-3.5 text-muted" strokeWidth={2.4} aria-hidden />
      </summary>
      <ul className="absolute end-0 z-30 mt-2 w-56 rounded-2xl bg-surface p-1.5 shadow-[var(--shadow-float)] ring-1 ring-border">
        {SORTS.map((s) => (
          <li key={s}>
            <Link
              href={qs({ sort: s === "recent" ? undefined : s }) as never}
              aria-current={sort === s ? "true" : undefined}
              className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-[13px] font-semibold transition hover:bg-surface-2 ${
                sort === s ? "text-foreground" : "text-muted"
              }`}
            >
              {t(`sort.${s}`)}
              {sort === s && <Check className="size-4" strokeWidth={2.5} aria-hidden />}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );

  const budgetBody = (
    <>
      <div className="flex flex-wrap gap-1.5">
        {buckets.map((b) => {
          const on = (b.min ?? 0) === (min ?? 0) && (b.max ?? 0) === (max ?? 0);
          return (
            <Link
              key={b.key}
              href={qs({
                min: b.min ? String(b.min) : undefined,
                max: b.max ? String(b.max) : undefined,
              }) as never}
              className={chip(on, "sm")}
            >
              {t(deal === "rent" ? `rentBuckets.${b.key}` : `priceBuckets.${b.key}`)}
            </Link>
          );
        })}
        {(min || max || priceInverted) && (
          <Link
            href={qs({ min: undefined, max: undefined }) as never}
            className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-full px-3 text-[12px] font-semibold text-muted transition hover:text-foreground"
          >
            <X className="size-3" strokeWidth={2.5} aria-hidden /> {t("allPrices")}
          </Link>
        )}
      </div>

      {/* An exact bracket, for someone whose budget is not one of four. */}
      <Form
        action={`/${locale}/annonces`}
        className="mt-3 flex flex-wrap items-end gap-2 border-t border-border pt-3"
      >
        {carried(["min", "max"])}
        {/* Keyed on the address: a bracket chip or « Tous les prix » is a
            client navigation, and the numbers must follow it. */}
        <BudgetFields
          key={`${minAsked ?? ""}-${maxAsked ?? ""}`}
          defaultMin={minAsked ? String(minAsked) : ""}
          defaultMax={maxAsked ? String(maxAsked) : ""}
          minLabel={t("minLabel")}
          maxLabel={t("maxLabel")}
          maxPlaceholder={t("maxPlaceholder")}
          step={deal === "rent" ? 50 : 1000}
          invertedMessage={t("rangeInverted")}
        />
        <button type="submit" className="mazed-btn-luxe tap-target h-11 shrink-0 px-4 text-[12.5px]">
          {t("apply")}
        </button>
      </Form>
    </>
  );

  const budgetMenu = (where: "phone" | "desktop") => (
    <details
      key={`budget-${where}-${min ?? ""}-${max ?? ""}`}
      open={priceInverted}
      className={where === "desktop" ? "relative" : "overflow-hidden rounded-2xl border border-border bg-surface"}
    >
      <summary
        className={
          where === "desktop"
            ? MENU_BUTTON
            : "tap-target flex cursor-pointer list-none items-center justify-between gap-3 px-3.5 py-2.5 [&::-webkit-details-marker]:hidden"
        }
      >
        <span className="inline-flex items-center gap-2 text-[12.5px] font-bold text-foreground">
          <Wallet className="size-4 text-muted" strokeWidth={2} aria-hidden />
          {t(deal === "rent" ? "budgetRent" : "budget")}
        </span>
        <span
          className={`mazed-tabular text-[11.5px] font-semibold ${
            priceInverted ? "text-[var(--danger)]" : priceLabel ? "text-foreground" : "text-muted"
          }`}
        >
          {priceInverted ? t("budgetToFix") : priceLabel ?? (where === "desktop" ? "" : t("allPrices"))}
        </span>
        {where === "desktop" && <ChevronDown className="size-3.5 text-muted" strokeWidth={2.4} aria-hidden />}
      </summary>
      <div
        className={
          where === "desktop"
            ? "absolute start-0 z-30 mt-2 w-[420px] rounded-2xl bg-surface p-3 shadow-[var(--shadow-float)] ring-1 ring-border"
            : "border-t border-border p-3"
        }
      >
        {budgetBody}
      </div>
    </details>
  );

  const moreBody = (
    <Form
      action={`/${locale}/annonces`}
      className="grid gap-3 sm:grid-cols-2"
    >
      {carried(["surface", "rooms", "furnished", "avail"])}

      <label className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
        {t("surfaceMin")}
        <input
          type="number"
          name="surface"
          min={0}
          step={10}
          inputMode="numeric"
          defaultValue={surface ? String(surface) : ""}
          placeholder="100"
          className="mazed-tabular mt-1 h-11 w-full rounded-xl border border-border bg-surface-2 px-3 text-[16px] font-bold text-foreground outline-none transition placeholder:font-normal placeholder:text-muted focus:border-foreground/40 focus:bg-surface"
        />
      </label>

      <label className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
        {t("roomsMin")}
        <select
          name="rooms"
          defaultValue={roomsMin ? String(roomsMin) : ""}
          className="mt-1 h-11 w-full appearance-none rounded-xl border border-border bg-surface-2 px-3 text-[15px] font-bold text-foreground outline-none focus:border-foreground/40"
        >
          <option value="">{t("anyValue")}</option>
          {[1, 2, 3, 4, 5].map((n) => (
            <option key={n} value={n}>{t("roomsAtLeast", { count: n })}</option>
          ))}
        </select>
      </label>

      {deal === "rent" && (
        <>
          <label className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
            {t("furnishedLabel")}
            <select
              name="furnished"
              defaultValue={furnished ?? ""}
              className="mt-1 h-11 w-full appearance-none rounded-xl border border-border bg-surface-2 px-3 text-[15px] font-bold text-foreground outline-none focus:border-foreground/40"
            >
              <option value="">{t("anyValue")}</option>
              {FURNISHED.map((f) => (
                <option key={f} value={f}>{t(`furnished.${f}`)}</option>
              ))}
            </select>
          </label>
          <label className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
            {t("availBy")}
            <input
              type="date"
              name="avail"
              defaultValue={availBy ?? ""}
              className="mt-1 h-11 w-full rounded-xl border border-border bg-surface-2 px-3 text-[15px] font-bold text-foreground outline-none focus:border-foreground/40"
            />
          </label>
        </>
      )}

      <div className="flex items-center gap-2 sm:col-span-2">
        <button type="submit" className="mazed-btn-luxe tap-target h-11 px-5 text-[12.5px]">
          {t("apply")}
        </button>
        {moreActive && (
          <Link
            href={qs({ surface: undefined, rooms: undefined, furnished: undefined, avail: undefined }) as never}
            className="tap-target inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11.5px] font-semibold text-muted transition hover:text-foreground"
          >
            <X className="size-3" strokeWidth={2.5} aria-hidden /> {t("clearMore")}
          </Link>
        )}
      </div>
    </Form>
  );

  const moreMenu = (where: "phone" | "desktop") => (
    <details
      key={`more-${where}-${moreChips.join("|")}`}
      open={moreActive && where === "phone"}
      className={where === "desktop" ? "relative" : "overflow-hidden rounded-2xl border border-border bg-surface"}
    >
      <summary
        className={
          where === "desktop"
            ? MENU_BUTTON
            : "tap-target flex cursor-pointer list-none items-center justify-between gap-3 px-3.5 py-2.5 [&::-webkit-details-marker]:hidden"
        }
      >
        <span className="inline-flex items-center gap-2 text-[12.5px] font-bold text-foreground">
          <SlidersHorizontal className="size-4 text-muted" strokeWidth={2} aria-hidden />
          {t("moreFilters")}
          {where === "desktop" && moreChips.length > 0 && (
            <span className="mazed-tabular inline-grid size-5 place-items-center rounded-full bg-foreground text-[11px] font-extrabold text-[var(--background)]">
              {moreChips.length}
            </span>
          )}
        </span>
        {where === "phone" && (
          <span className={`text-[11.5px] font-semibold ${moreActive ? "text-foreground" : "text-muted"}`}>
            {moreActive ? moreChips.join(" · ") : t("moreNone")}
          </span>
        )}
        {where === "desktop" && <ChevronDown className="size-3.5 text-muted" strokeWidth={2.4} aria-hidden />}
      </summary>
      <div
        className={
          where === "desktop"
            ? "absolute end-0 z-30 mt-2 w-[460px] rounded-2xl bg-surface p-3 shadow-[var(--shadow-float)] ring-1 ring-border"
            : "border-t border-border p-3"
        }
      >
        {moreBody}
      </div>
    </details>
  );

  const dealTabs = (
    <div role="tablist" aria-label={t("dealAria")} className="mazed-segment w-full sm:w-auto">
      {DEALS.map((k) => {
        const on = (deal ?? "all") === k;
        return (
          <Link
            key={k}
            role="tab"
            aria-selected={on}
            href={qs({
              deal: k === "all" ? undefined : k,
              min: undefined,
              max: undefined,
              // Rental-only filters do not follow the visitor to the sales.
              furnished: k === "rent" ? furnished ?? undefined : undefined,
              avail: k === "rent" ? availBy ?? undefined : undefined,
            }) as never}
            className="tap-target"
          >
            {t(`deal.${k}`)}
          </Link>
        );
      })}
    </div>
  );

  const filtersOn = filterSummary.length;
  // « Le marché en chiffres », for the place being browsed: its block on
  // /marche when the governorate is a real one, the page's top otherwise.
  const marketGov = sp.gov && (TUNISIAN_GOVERNORATES as readonly string[]).includes(sp.gov) ? sp.gov : null;

  // « Enregistrer une demande » for this very search (0168): the form opens on
  // its filters, and `via` says which of the page's offers was tapped.
  const demandesOn = settings.feature_requests;
  const demandeHref = (via: DemandeVia) => qs({ sort: undefined, via }).replace("/annonces", "/demandes/nouvelle");
  const narrowed = Boolean(sp.cat || sp.gov || sp.q || min || max || moreActive || deal);
  // The card among the annonces, after this many of them (0 = none) — only
  // where the list goes on past it; a shorter one ends on the band below.
  const cardAfter = demandesOn && !mapView ? settings.requests_cta_card_after : 0;

  return (
    <main className="mx-auto max-w-[var(--max-w-wide)] px-4 pb-6 pt-4 lg:px-8 lg:pb-12 lg:pt-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdSafe(breadcrumbLd(crumbs)) }} />
      {rows.length > 0 && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdSafe(itemListLd(rows.map((r) => absoluteUrl(`/${locale}/annonces/${r.id}`)))) }}
        />
      )}
      {/* No visible title. The filters and the first row of results are the
          heading; the h1 stays for assistive tech and search engines. */}
      <h1 className="sr-only">{landingHeading}</h1>
      {/* GA's « search », from whichever box sent it (header, home, this page,
          the microphone): the words as typed — before a natural search turned
          them into filters — with what looks like a phone or an e-mail taken out. */}
      {(sp.nlq || sp.q) && (
        <TrackEvent
          name="search"
          params={{
            search_term: cleanSearchTerm(sp.nlq || sp.q),
            q: cleanSearchTerm(sp.nlq || sp.q),
            deal: deal ?? undefined, cat: sp.cat, gov: sp.gov, results: total,
            // Whether the natural search read filters out of the words; a
            // visitor who asked for the words as typed (nl=0) is not judged.
            understood: sp.nlq ? true : sp.nl === "0" ? undefined : false,
          }}
        />
      )}
      {/* The filters in use and the order chosen — every menu is a plain GET,
          so the page itself is where a change is seen. */}
      {(activeFilters.length > 0 || (sp.sort && sp.sort !== "recent")) && (
        <TrackEvent
          name="catalogue_view"
          params={{ deal: deal ?? undefined, cat: sp.cat, gov: sp.gov, sort: sp.sort, filters: activeFilters, results: total, page }}
        />
      )}

      {/* Keyword search for phones. The header search is desktop-only, so a
          phone could reach the catalogue but never search it. A plain GET form:
          it works before hydration and carries the active filters along. */}
      <Form action={`/${locale}/annonces`} role="search" className="relative lg:hidden">
        <input type="hidden" name="via" value="search" />
        {carried(["q"])}
        <Search
          aria-hidden
          className="pointer-events-none absolute start-4 top-1/2 size-[18px] -translate-y-1/2 text-muted"
          strokeWidth={2}
        />
        {/* 16px text: iOS zooms the whole page into any smaller input on focus.
            Keyed on `q`: clearing the search, a link or the back button is a
            client navigation, and an uncontrolled input that has been typed
            in would otherwise keep the old words. */}
        <input
          key={sp.q ?? ""}
          type="search"
          name="q"
          defaultValue={sp.q ?? ""}
          placeholder={t("searchPlaceholder")}
          aria-label={t("searchLabel")}
          enterKeyHint="search"
          className="h-12 w-full rounded-full border border-border bg-surface pe-12 ps-11 text-[16px] text-foreground shadow-[var(--shadow-sm)] outline-none transition placeholder:text-muted focus:border-foreground/40"
        />
        {/* Say it instead: the words fill the box and the form is sent. */}
        <VoiceSearchButton className="absolute end-1 top-1/2 -translate-y-1/2" />
      </Form>

      {/* ── Toolbar ── Buy or rent first: the one question that changes every
          other filter (a rent is per month, its budget is in hundreds).
          Changing it clears the price, which belongs to the other deal's scale. */}
      <div className="mt-3 lg:mt-0">{dealTabs}</div>

      {/* ── Filtrer, on a phone ──────────────────────────────────────────
          At 390 px the categories, the places and the two panels took the
          whole first screen before a single annonce. On a phone they fold
          behind one row that says what is set; a desktop has the room and
          always shows them. A checkbox and its label rather than a script:
          like everything else here, it opens before any JavaScript has run.
          Open on arrival when the budget needs correcting. */}
      <input
        type="checkbox"
        id="catalogue-filters"
        defaultChecked={priceInverted}
        aria-controls="catalogue-filters-panel"
        className="peer sr-only lg:hidden"
      />
      <div className="mt-2.5 flex items-center gap-2 peer-checked:[&_.chevron]:rotate-180 peer-focus-visible:[&_label]:ring-2 peer-focus-visible:[&_label]:ring-foreground/40 lg:hidden">
        <label
          htmlFor="catalogue-filters"
          className="tap-target flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-full border border-border bg-surface px-3.5 py-2.5"
        >
          <span className="inline-flex shrink-0 items-center gap-2 text-[12.5px] font-bold text-foreground">
            <SlidersHorizontal className="size-4 text-muted" strokeWidth={2} aria-hidden />
            {t("filtersToggle")}
            {filtersOn > 0 && !priceInverted && (
              <span className="mazed-tabular inline-grid size-5 place-items-center rounded-full bg-foreground text-[11px] font-extrabold text-[var(--background)]">
                {filtersOn}
              </span>
            )}
          </span>
          <span
            className={`min-w-0 flex-1 truncate text-end text-[11.5px] font-semibold ${
              priceInverted ? "text-[var(--danger)]" : filtersOn ? "text-foreground" : "text-muted"
            }`}
          >
            {filtersOn ? filterSummary.join(" · ") : t("filtersNone")}
          </span>
          <ChevronDown className="chevron size-4 shrink-0 text-muted transition" strokeWidth={2} aria-hidden />
        </label>
        {sortMenu("phone")}
      </div>

      <div id="catalogue-filters-panel" className="hidden peer-checked:block lg:block">
        {/* Property is filtered by what it IS and where it is — the two
            questions a buyer actually starts from. The types are one line that
            scrolls on a phone and wraps on a desktop, with the three menus at
            the end of it. */}
        <div className="mt-3 flex items-center gap-2 lg:flex-wrap">
          <div className="hide-scrollbar -mx-4 flex min-w-0 flex-1 gap-2 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
            <Link href={qs({ cat: undefined, cats: undefined }) as never} className={chip(!active && multiCats.length === 0)}>
              {t("allCategories")}
            </Link>
            {leaves.map((c) => (
              <Link
                key={c.id}
                href={qs({ cat: c.slug, cats: undefined }) as never}
                className={chip(active?.slug === c.slug || multiCats.some((m) => m.id === c.id))}
              >
                {categoryLabel(c, locale)}
              </Link>
            ))}
          </div>
          <div className="ms-auto hidden shrink-0 items-center gap-2 lg:flex">
            {budgetMenu("desktop")}
            {moreMenu("desktop")}
            {sortMenu("desktop")}
          </div>
        </div>

        <div className="hide-scrollbar -mx-4 mt-2.5 flex gap-1.5 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
          <Link href={qs({ gov: undefined, del: undefined, govs: undefined }) as never} className={chip(!sp.gov && multiGovs.length === 0, "sm")}>
            {t("allTunisia")}
          </Link>
          {govs.map((g) => (
            <Link
              key={g}
              href={qs({ gov: g, del: undefined, govs: undefined }) as never}
              className={chip(sp.gov === g || multiGovs.includes(g), "sm")}
            >
              {governorateLabel(g, locale)}
            </Link>
          ))}
        </div>

        {/* The governorate's délégations, once one is chosen — the ones with
            annonces online, so no chip leads to an empty page. */}
        {sp.gov && dels.length > 0 && (
          <nav aria-label={t("delegationsLabel")} className="hide-scrollbar -mx-4 mt-2 flex gap-1.5 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
            <Link href={qs({ del: undefined }) as never} className={chip(!del, "sm")}>
              {t("allDelegations")}
            </Link>
            {dels.map((d) => (
              <Link
                key={d}
                href={qs({ del: d }) as never}
                aria-current={del === d ? "true" : undefined}
                className={chip(del === d, "sm")}
              >
                {delegationLabel(d, locale)}
              </Link>
            ))}
          </nav>
        )}

        {/* The budget and the other filters, as accordions, on a phone. */}
        <div className="mt-3 space-y-2 lg:hidden">
          {budgetMenu("phone")}
          {moreMenu("phone")}
        </div>
      </div>

      {settings.feature_natural_search && sp.nlq && (
        <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-surface-2 px-3 py-2 text-[12.5px] text-foreground ring-1 ring-border">
          <Sparkles className="size-3.5 shrink-0 text-foreground" aria-hidden />
          <span>{t("understood", { query: sp.nlq })}</span>
          <Link href={`/annonces?q=${encodeURIComponent(sp.nlq)}&nl=0` as never} className="font-bold text-foreground underline-offset-2 hover:underline">
            {t("searchAsTyped")}
          </Link>
        </p>
      )}

      <FeaturedAgencies shops={featured} />

      {/* « À la une »: the « Top de la recherche » annonces, above the list
          rather than at its head, so the list itself opens on the newest one. */}
      {topStripShown && (
        <section className="mt-6" aria-labelledby="top-strip-title">
          <h2 id="top-strip-title" className="text-[15px] font-extrabold text-foreground">
            {t("topStripTitle")}
          </h2>
          <Impressions ids={topRows.map((r) => r.id)} surface="catalogue_top" />
          <ul className="-mx-4 mt-3 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:scroll-px-0 sm:grid sm:grid-cols-2 sm:gap-x-3 sm:gap-y-7 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3 lg:gap-x-5 xl:grid-cols-4">
            {topRows.map((r, i) => (
              <li key={r.id} className="w-[46vw] max-w-[260px] shrink-0 snap-start sm:w-auto sm:max-w-none">
                <AnnonceCard
                  listing={r}
                  // The strip is what a phone shows first, two cards wide: their photos are the
                  // page's first picture, and loaded last while lazy (LCP 7 s on a slow 4G, 2026-12-06).
                  priority={i < 2}
                  sizes="(min-width: 1280px) 300px, (min-width: 1024px) 30vw, (min-width: 640px) 45vw, 46vw"
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* The results' own heading: how many, of what, where. */}
      <div className="mt-6 flex flex-wrap items-center gap-x-2 gap-y-1">
        <h2 className="text-[15px] font-extrabold text-foreground">
          {t("resultCount", { count: total })}
          {active ? ` · ${categoryLabel(active, locale)}` : ""}
          {sp.gov ? ` · ${governorateLabel(sp.gov, locale)}` : ""}
        </h2>
        {sp.q?.trim() && (
          <Link
            href={qs({ q: undefined }) as never}
            aria-label={t("clearSearch", { query: sp.q.trim() })}
            className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-0.5 text-[12.5px] font-semibold text-foreground ring-1 ring-border transition hover:ring-foreground/40"
          >
            {t("queryChip", { query: sp.q.trim() })}
            <X className="size-3" aria-hidden />
          </Link>
        )}
        {settings.feature_catalogue_map && (
          <nav aria-label={t("viewLabel")} className="order-last ms-auto inline-flex rounded-full bg-surface-2 p-0.5 ring-1 ring-border sm:order-none">
            {([["list", undefined, List], ["map", "carte", MapIcon]] as const).map(([key, vue, Icon]) => {
              const on = key === "map" ? mapView : !mapView;
              return (
                <Link
                  key={key}
                  href={qs({ vue, page: undefined, ...(vue ? {} : { zone: undefined }) }) as never}
                  aria-current={on ? "true" : undefined}
                  className={`tap-target inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-bold transition ${
                    on ? "bg-foreground text-[var(--background)]" : "text-muted hover:text-foreground"
                  }`}
                >
                  <Icon className="size-3.5" strokeWidth={2.4} aria-hidden /> {t(`view.${key}`)}
                </Link>
              );
            })}
          </nav>
        )}
        {settings.public_stats_enabled && (
          <Link
            href={(marketGov ? `/marche#${governorateSlug(marketGov)}` : "/marche") as never}
            className="ms-auto inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-muted transition hover:text-foreground"
          >
            <BarChart3 className="size-3.5" strokeWidth={2.2} aria-hidden />
            {marketGov ? t("marketLinkIn", { gov: governorateLabel(marketGov, locale) }) : t("marketLink")}
          </Link>
        )}
      </div>

      {/* The demande, on the first screen: above the results, not only under
          the last of them. Not over an empty list (its own box offers it) nor
          the map (its zone button does). */}
      {demandesOn && settings.requests_cta_top && rows.length > 0 && !mapView && (
        <DemandeLine
          href={demandeHref("top")}
          via="top"
          title={narrowed ? t("demandeTopTitle") : t("demandeTopTitleAny")}
          body={t("demandeBody")}
          className="mt-3"
        />
      )}

      {rows.length === 0 ? (
        <div className="mt-6 rounded-3xl border border-dashed border-border bg-surface-2/40 px-6 py-14 text-center">
          <span className="inline-grid size-12 place-items-center rounded-full bg-surface text-muted ring-1 ring-border">
            <SearchX className="size-5" aria-hidden />
          </span>
          <p className="mt-4 text-[15px] font-extrabold text-foreground">{t("emptyTitle")}</p>
          <p className="mt-1 text-[13px] text-muted">{demandesOn ? t("emptyBodyDemande") : t("emptyBody")}</p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {/* Nothing here yet: keep the search, be told when it comes. */}
            {demandesOn && (
              <Link
                href={demandeHref("empty") as never}
                data-track="demande_cta"
                data-track-via="empty"
                className="tap-target inline-flex items-center gap-1.5 rounded-full bg-foreground px-4 py-2 text-[12.5px] font-bold text-[var(--background)]"
              >
                <BellRing className="size-3.5" aria-hidden /> {t("requestCta")}
              </Link>
            )}
            {/* A way out. Seven of the eight category chips are empty at this
                catalogue size, and this state used to be text only. */}
            {narrowed && (
              <Link
                href={"/annonces" as never}
                className={`tap-target inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[12.5px] font-bold ${
                  demandesOn ? "bg-surface text-foreground ring-1 ring-border hover:ring-foreground/40" : "bg-foreground text-[var(--background)]"
                }`}
              >
                <X className="size-3.5" aria-hidden /> {t("clearFilters")}
              </Link>
            )}
          </div>
        </div>
      ) : mapView ? (
        <Optional name="catalogue-map">
          <CatalogueMap
            points={mapPoints}
            unplaced={unplaced}
            start={mapStart}
            initialZone={zone}
            alertBase={settings.feature_requests ? qs({ sort: undefined, vue: undefined, zone: undefined, via: "map" }).replace("/annonces", "/demandes/nouvelle") : null}
            locale={locale}
          />
        </Optional>
      ) : (
        <>
        <Impressions ids={rows.map((r) => r.id)} surface="catalogue" />
        <ul className={`mt-4 grid gap-x-3 gap-y-7 ${phoneCols} sm:grid-cols-2 lg:grid-cols-3 lg:gap-x-5 lg:gap-y-9 xl:grid-cols-4`}>
          {rows.map((r, i) => (
            <Fragment key={r.id}>
              <li>
                <AnnonceCard
                  listing={r}
                  // The first row only: on a phone that is one or two photos, and four
                  // high-priority downloads competed with the first one (2026-11-25). Not
                  // under the « À la une » strip, whose photos come first on the screen.
                  priority={!topStripShown && i < (settings.catalogue_phone_columns === 2 ? 2 : 1)}
                  sizes={`(min-width: 1280px) 300px, (min-width: 1024px) 30vw, (min-width: 640px) 45vw, ${settings.catalogue_phone_columns === 2 ? "46vw" : "92vw"}`}
                  // Kept in by the « libre avant » filter because the owner gave
                  // no date: say so, rather than let it pass as a match.
                  note={availBy && r.deal_type === "rent" && !r.available_from ? t("availUnconfirmed") : null}
                />
              </li>
              {/* An advertising space across the grid, after the first four
                  cards — or after the last when there are fewer. Nothing when
                  no campaign runs. */}
              {i === Math.min(3, rows.length - 1) && (
                <AdBanners banners={adBanners} as="li" className="col-span-full" />
              )}
              {cardAfter > 0 && i === cardAfter - 1 && rows.length > cardAfter && (
                <li>
                  <DemandeCard
                    href={demandeHref("card")}
                    title={narrowed ? t("demandeCardTitle") : t("demandeCardTitleAny")}
                    body={t("demandeBody")}
                    cta={t("requestCta")}
                  />
                </li>
              )}
            </Fragment>
          ))}
        </ul>
        </>
      )}

      {/* The way to the next page (2026-11-25, the owner from his phone: « I don't
          like the place of the next page, make it clearer »): right under the
          last annonce, before the demande box — it used to come after it, a
          small button pushed to one side — with where you are in words and
          two big buttons; the page numbers from a tablet up. */}
      {lastPage > 1 && !mapView && (
        <nav className="mt-8 rounded-3xl border border-border bg-surface p-4 lg:p-5" aria-label={t("pagination")}>
          <p className="mazed-tabular text-center text-[13px] font-semibold text-muted">
            {t("pageOf", { page: formatNumber(page, locale), pages: formatNumber(lastPage, locale) })}
          </p>
          <div className="mt-3 flex gap-2">
            {page > 1 && (
              <Link
                href={qs({ page: page - 1 > 1 ? String(page - 1) : undefined }) as never}
                className="mazed-btn-quiet tap-target h-12 flex-1 items-center justify-center gap-1.5 text-[14px] font-bold"
              >
                <ChevronLeft className="size-5 rtl:-scale-x-100" aria-hidden /> {t("previousPage")}
              </Link>
            )}
            {page < lastPage && (
              <Link
                href={qs({ page: String(page + 1) }) as never}
                className="mazed-btn-luxe tap-target h-12 flex-1 items-center justify-center gap-1.5 text-[14px] font-bold text-[var(--background)]"
              >
                {t("nextPage")} <ChevronRight className="size-5 rtl:-scale-x-100" aria-hidden />
              </Link>
            )}
          </div>
          <div className="mt-3 hidden flex-wrap items-center justify-center gap-1.5 sm:flex">
            {pageNumbers(page, lastPage).map((n, i) =>
              n === null ? (
                <span key={`gap-${i}`} aria-hidden className="px-1 text-muted">…</span>
              ) : n === page ? (
                <span key={n} aria-current="page" className="mazed-tabular grid size-9 place-items-center rounded-full bg-foreground text-[13px] font-bold text-[var(--background)]">
                  {formatNumber(n, locale)}
                </span>
              ) : (
                <Link
                  key={n}
                  href={qs({ page: n > 1 ? String(n) : undefined }) as never}
                  className="mazed-tabular grid size-9 place-items-center rounded-full text-[13px] font-bold text-foreground ring-1 ring-border transition hover:ring-foreground/40"
                >
                  {formatNumber(n, locale)}
                </Link>
              ),
            )}
          </div>
        </nav>
      )}

      {/* Nothing here, or nothing right: keep the search as a demande and be
          told when it is answered (0168). Same filters, nothing to retype —
          the words too: the form keeps them in « Autres souhaits » and says
          they are not a criterion (src/lib/requests/prefill.ts). */}
      {/* Over an empty list the box above already offers it. */}
      {demandesOn && rows.length > 0 && (
        <section className="mazed-band-warm mt-10 flex flex-col items-start gap-3 rounded-3xl border border-border p-5 sm:flex-row sm:items-center sm:justify-between lg:p-7">
          <div>
            <p className="text-[15px] font-extrabold text-foreground">{t("requestCtaTitle")}</p>
            <p className="mt-0.5 max-w-xl text-[12.5px] leading-relaxed text-muted">{t("requestCtaBody")}</p>
          </div>
          <Link
            href={demandeHref("bottom") as never}
            data-track="demande_cta"
            data-track-via="bottom"
            className="mazed-btn-luxe tap-target inline-flex shrink-0 items-center gap-1.5 px-4 py-2.5 text-[13px]"
          >
            <BellRing className="size-4" aria-hidden /> {t("requestCta")}
          </Link>
        </section>
      )}

      {/* « Guides utiles » (0208): how to buy or rent, under what is for sale
          or for rent here. Nothing while no guide is online. */}
      <Suspense fallback={null}>
        <GuidesStrip deal={deal} categorySlug={active?.slug ?? null} via="catalogue" />
      </Suspense>
    </main>
  );
}
