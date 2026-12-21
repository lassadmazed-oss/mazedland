import { cache, Suspense } from "react";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getServiceSupabase } from "@/lib/supabase/admin";
import { getServerSupabase } from "@/lib/supabase/server";
import { propertyPhotoUrl } from "@/lib/imageUrl";
import { absoluteUrl } from "@/lib/siteUrl";
import { cn, formatDate, formatNumber, formatTND } from "@/lib/utils";
import { asDealType, firstMonthCost } from "@/lib/listings/deal";
import { categoryLabel } from "@/lib/i18n";
import { governorateLabel } from "@/lib/tunisia";
import { canonicalDelegation, shownDelegation } from "@/lib/delegations";
import { routing } from "@/i18n/routing";
import { Ltr } from "@/components/ui/Ltr";
import { LtrNumbers } from "@/components/ui/LtrNumbers";
import { PhonePhotos } from "@/components/listing/PhonePhotos";
import { GalleryMosaic } from "@/components/listing/GalleryMosaic";
import { LG_UP } from "@/components/ui/HiddenAt";
import { ContactReveal } from "./ContactReveal";
import { StickyContact } from "./StickyContact";
import { ReportListing } from "./ReportListing";
import { VisitRequest } from "./VisitRequest";
import { PriceOffer, type OpenOffer } from "./PriceOffer";
import { PriceQuestion, type OpenQuestion } from "./PriceQuestion";
import { FeatureOnPages, type OpenFeature, type SellerPromotion } from "./FeatureOnPages";
import { getAdminSession } from "@/lib/admin/session";
import { canOpen } from "@/lib/admin/sections";
import { consentHistory } from "@/lib/consents/server";
import { currentConsents } from "@/lib/consents/model";
import { OPEN_REQUEST_STATUSES, isFeaturedRequest, type SocialChannel } from "@/lib/social/channels";
import { connectedAccounts, termsCoverFeaturing } from "@/lib/social/server";
import { CompareToggle } from "@/components/compare/CompareToggle";
import type { VisitSlot, VisitStatus } from "@/lib/visits";
import { shownStatus, takesOffers, type OfferStatus } from "@/lib/offers";
import { isEditable } from "@/lib/listings/edit";
import { getSettings } from "@/lib/settings/server";
import { Optional } from "@/components/ui/Optional";
import { ListingMap } from "@/components/map/ListingMap";
import { FavoriteButton } from "@/components/property/FavoriteButton";
import { ShareButton } from "@/components/listing/ShareButton";
import { CreditSimulator } from "@/components/listing/CreditSimulator";
import { ReactiveBadge } from "@/components/agency/ReactiveBadge";
import { loadReactivity, reactiveRules } from "@/lib/pro/reactivity";
import { shareText } from "@/lib/share";
import { RelatedListings } from "@/components/listing/RelatedListings";
import { GuidesStrip } from "@/components/guides/GuidesStrip";
import { DemandeLine } from "@/components/requests/DemandeCta";
import { requestHrefFromListing } from "@/lib/requests/prefill";
import { ViewTracker } from "@/components/listing/ViewTracker";
import { AdSlot } from "@/components/ads/AdSlot";
import {
  ArrowUpDown,
  BadgeCheck,
  Bath,
  BedDouble,
  Building2,
  CalendarDays,
  Car,
  CheckCircle2,
  ChevronRight,
  Clock,
  Eye,
  FileCheck,
  Flame,
  Hammer,
  Hash,
  Home,
  Layers,
  MapPin,
  PencilLine,
  Plug,
  Ruler,
  ShieldAlert,
  Snowflake,
  Store,
  Trees,
  Waves,
  Wallet,
} from "lucide-react";
import { langOf, levelsFact } from "@/lib/listings/levels";
import { homesSummary, parseUnits, UNITS_KEY, unitStatusWords, unitTypeWords, unitsSummary } from "@/lib/listings/units";
import { viewsShown } from "@/lib/listings/views";
import type { Metadata } from "next";
import { jsonLdSafe } from "@/lib/jsonld";
import { breadcrumbLd, clip, listingDescription, listingSeoTitle, placeWords, seoText } from "@/lib/seo";

export const dynamic = "force-dynamic";

/**
 * Who is looking, from the session's token checked locally against the
 * project's public key (getClaims, ES256) — not a call to the Auth server on
 * every annonce opened (2026-11-25, the speed plan). Only the id is read here.
 */
async function viewer(client: Awaited<ReturnType<typeof getServerSupabase>>): Promise<{ id: string } | null> {
  const { data } = await client.auth.getClaims();
  const sub = data?.claims?.sub;
  return typeof sub === "string" && sub ? { id: sub } : null;
}

/**
 * One annonce.
 *
 * Note what is NOT on this page: the seller's phone number. `contact_phone` is
 * granted to service_role alone (0146), so it is not in the HTML and cannot
 * be — ContactReveal fetches it on a click, and that click is logged and
 * rate-limited. On a property site that is not a nicety: a list of everyone
 * selling land in a governorate is something an agency would pay for.
 *
 * THE LOOK (2026-10-31 redesign), after the pages of Zillow, Idealista and
 * Airbnb: the photos first — a swipe carousel with « 3 / 12 » on a phone, a
 * mosaic that opens a full-screen gallery on a desktop — then what it is,
 * where, and the three figures a buyer sorts on; the price and the way to
 * reach the seller in a card that follows the page down on a desktop and
 * sits under the title on a phone, where a bar at the foot keeps the number
 * one tap away.
 */

type Row = {
  id: string; title: string; description: string | null;
  price: number | null; price_on_request: boolean; negotiable: boolean;
  governorate: string; delegation: string | null; address: string | null;
  attributes: Record<string, unknown> | null;
  contact_name: string | null; show_phone: boolean;
  status: string; published_at: string | null; expires_at: string | null;
  rejection_reason: string | null;
  reference: string | null;
  seller_id: string;
  category:
    | { id: string; slug: string; label_fr: string; label_ar: string | null; kind: string }
    | { id: string; slug: string; label_fr: string; label_ar: string | null; kind: string }[]
    | null;
  photos: { storage_path: string; sort_order: number }[] | null;
  deal_type: string | null;
  deposit_amount: number | null;
  charges_amount: number | null;
  furnished: string | null;
  available_from: string | null;
  min_lease_months: number | null;
  availability: string | null;
  /** The point visitors see (0212): the pin, or near it. */
  lat: number | string | null;
  lng: number | string | null;
  location_exact: boolean | null;
  shop_id: string | null;
  review_flags: string[] | null;
  /** The Mazed team confirmed this annonce with its owner (Prospection, 0218). */
  team_confirmed_at: string | null;
  /** Distinct visitors, the seller left out (0152): shown from `listing_views_public_min` on. */
  view_count: number | null;
};

const SELECT = `
  id, title, description, price, price_on_request, negotiable,
  governorate, delegation, address, attributes, contact_name, show_phone, status,
  published_at, expires_at, seller_id, reference, rejection_reason, review_flags,
  deal_type, deposit_amount, charges_amount, furnished, available_from,
  min_lease_months, availability, shop_id, lat, lng, location_exact, team_confirmed_at, view_count,
  category:categories (id, slug, label_fr, label_ar, kind),
  photos:listing_photos (storage_path, sort_order)
`;

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

/** The phone column's seller card, which StickyContact steps away from. */
const CONTACT_CARD_ID = "annonce-contact";

// How a non-public status reads in the seller's own preview banner:
// `listing.previewStatus.<status>` in messages/.

const OG_LOCALE: Record<string, string> = { fr: "fr_TN", ar: "ar_TN" };

/** An icon for the facts a category defines, by field key; a tick for the rest. */
const FACT_ICONS: Record<string, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  area_sqm: Ruler,
  rooms: BedDouble,
  bathrooms: Bath,
  floor: Building2,
  levels: Layers,
  year_built: CalendarDays,
  buildable: Hammer,
  titled: FileCheck,
  serviced: Plug,
  air_conditioning: Snowflake,
  heating: Flame,
  elevator: ArrowUpDown,
  rent_income: Wallet,
  parking: Car,
  garden: Trees,
  pool: Waves,
};

// `cache`: generateMetadata and the page both need the listing for the same
// request, and without it that was two identical database round trips.
const fetchListing = cache(async (id: string): Promise<Row | null> => {
  const admin = getServiceSupabase();
  if (!admin) return null;
  const { data } = await admin.from("listings").select(SELECT).eq("id", id).maybeSingle();
  return (data as Row | null) ?? null;
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string; locale: string }>;
}): Promise<Metadata> {
  const { id, locale } = await params;
  const [l, t, tRoot] = await Promise.all([
    fetchListing(id),
    getTranslations({ locale, namespace: "listing" }),
    getTranslations({ locale }),
  ]);
  if (!l) return { title: t("metaNotFound"), robots: { index: false } };
  // Visible to its seller and to an admin (see the page), never to a crawler.
  // The title stays with them too: the page answered « introuvable » to
  // everyone else, but the <title> still carried the draft's own words.
  if (l.status !== "published") {
    const user = await viewer(await getServerSupabase());
    let theirs = !!user && user.id === l.seller_id;
    if (user && !theirs) {
      const admin = getServiceSupabase();
      const { data: prof } = admin ? await admin.from("profiles").select("role").eq("id", user.id).maybeSingle() : { data: null };
      theirs = prof?.role === "admin";
    }
    return { title: theirs ? `${l.title} · Mazed Immo` : t("metaNotFound"), robots: { index: false } };
  }
  const price =
    l.price != null && !l.price_on_request
      ? t(asDealType(l.deal_type) === "rent" ? "rentAmount" : "priceAmount", {
          amount: formatNumber(Number(l.price), locale),
        })
      : t("priceOnRequest");
  // The facts lead when the seller's words are few (« ممتاز »): what, how big,
  // where, how much — in the page's language.
  const cat = one(l.category);
  const facts = (l.attributes ?? {}) as Record<string, unknown>;
  const area = Number(facts.area_sqm);
  const rooms = String(facts.rooms ?? "");
  // The title a search result shows, from the facts (src/lib/seo.ts): « Appartement S+1
  // à louer à El Mourouj 6 (Ben Arous) · 850 TND / mois ». The seller's own title stays the h1.
  const lang = langOf(locale);
  const noun = cat ? (tRoot.has(`publish.titleNoun.${cat.slug}`) ? tRoot(`publish.titleNoun.${cat.slug}` as "publish.titleNoun.appartements") : categoryLabel(cat, locale)) : "";
  const roomsWord = cat?.kind === "residential" && cat.slug !== "immeubles" && /^\d+$/.test(rooms) && Number(rooms) > 0 ? ` S+${rooms}` : "";
  const flats = cat?.slug === "immeubles" ? homesSummary(parseUnits(facts[UNITS_KEY]), lang) : "";
  const title = listingSeoTitle(lang, {
    what: noun ? `${noun}${roomsWord}${flats ? ` (${flats})` : ""}` : "",
    deal: asDealType(l.deal_type),
    place: placeWords(shownDelegation(l.governorate, l.delegation, locale), governorateLabel(l.governorate, locale)),
    price,
    fallback: l.title,
  });
  const description = listingDescription(
    l.description,
    [
      cat ? categoryLabel(cat, locale) : null,
      // A surface under 10 m² is a placeholder (« 1 »), not a fact; S+n only for a home that has rooms.
      Number.isFinite(area) && area >= 10 ? `${formatNumber(area, locale)} ${tRoot("common.sqm")}` : null,
      roomsWord ? roomsWord.trim() : null,
      governorateLabel(l.governorate, locale),
      price,
    ].filter(Boolean).join(" · "),
  );
  const url = `/${locale}/annonces/${l.id}`;
  const cover = (l.photos ?? []).slice().sort((a, b) => a.sort_order - b.sort_order)[0];
  const image = cover ? propertyPhotoUrl(cover.storage_path) : null;

  // An annonce is shared as a link — into WhatsApp, Messenger, a family group —
  // and the preview is what gets it opened. Without its own Open Graph block
  // the preview was the site-wide one: brand banner and slogan, no photo, no
  // price. `openGraph` replaces the parent's block instead of merging with it,
  // hence the site name, type and locale restated here — and `alternates`
  // likewise replaces the layout's, so the hreflang pair is this annonce's own.
  return {
    title: `${title} · Mazed Immo`,
    description,
    alternates: {
      canonical: url,
      languages: {
        ...Object.fromEntries(routing.locales.map((lc) => [lc, `/${lc}/annonces/${l.id}`])),
        "x-default": `/${routing.defaultLocale}/annonces/${l.id}`,
      },
    },
    openGraph: {
      type: "website",
      siteName: "Mazed Immo",
      locale: OG_LOCALE[locale],
      url,
      title,
      description,
      ...(image ? { images: [{ url: image, alt: l.title }] } : {}),
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title,
      description,
      ...(image ? { images: [image] } : {}),
    },
  };
}

export default async function AnnoncePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const locale = await getLocale();
  const [t, tRoot] = await Promise.all([getTranslations("listing"), getTranslations()]);
  const l = await fetchListing(id);
  if (!l) notFound();

  const category = one(l.category);
  const rent = asDealType(l.deal_type) === "rent";
  const reserved = l.availability === "reserved";
  const photos = (l.photos ?? [])
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((p) => ({ id: p.storage_path, storage_path: p.storage_path, sort_order: p.sort_order }));

  const admin = getServiceSupabase();

  // What depends only on the annonce starts now, beside the visitor check,
  // instead of after it (2026-11-25, the speed plan): the settings, the
  // seller's badge, the category's fields, the agence, and its « réactive » badge.
  const settingsP = getSettings();
  const sidesP = Promise.all([
    admin
      ? admin.rpc("has_verified_badge", { p_seller: l.seller_id })
      : Promise.resolve({ data: false }),
    admin && category
      ? admin
          .from("category_attributes")
          .select("field_key, label, unit, options, sort_order")
          .eq("category_id", category.id)
          .order("sort_order")
      : Promise.resolve({ data: [] }),
    // Published for a shop (0173): its card replaces the private seller's, while the shop is open.
    admin && l.shop_id
      ? admin.from("shops").select("slug, name, logo_path, verified_at").eq("id", l.shop_id).eq("status", "approved").maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  // « Agence réactive »: the agence of this annonce answers its visit requests fast.
  const reactivityP = Promise.all([sidesP, settingsP])
    .then(([[, , { data: openShop }], s]) =>
      openShop && admin && l.shop_id && s.feature_agency_reactive
        ? loadReactivity(admin, [l.shop_id as string], reactiveRules(s)).then((m) => m.get(l.shop_id as string))
        : undefined,
    )
    .catch(() => undefined);

  const userClient = await getServerSupabase();
  const user = await viewer(userClient);
  // Whether the visitor keeps it in « Favoris », beside the rest.
  const savedP = user
    ? userClient.from("watchlist").select("id").eq("user_id", user.id).eq("listing_id", l.id).maybeSingle()
    : Promise.resolve({ data: null });

  // An unpublished annonce stays visible to its seller, and to an admin. Every
  // link in « Mes annonces » — the title, the thumbnail, « Voir » — points here
  // and answered « Page introuvable » for drafts, annonces waiting for payment
  // or review, rejected, expired and sold ones alike.
  const isOwner = !!user && user.id === l.seller_id;
  const isPreview = l.status !== "published";
  let isAdmin = false;
  if (isPreview && user && !isOwner && admin) {
    const { data: prof } = await admin
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();
    isAdmin = prof?.role === "admin";
  }
  if (isPreview && !isOwner && !isAdmin) notFound();

  // « Demander une visite » (0174): the buyer's name and number to start from,
  // and the request they already have open on this annonce, if any.
  let visitDefaults = { name: "", phone: "" };
  let openVisit: { status: VisitStatus; when: string | null } | null = null;
  // « Proposer un prix » (0211): the buyer's offer still open (or agreed) here, and how many they made.
  let openOffer: OpenOffer | null = null;
  let offersMade = 0;
  // « Demander le prix » (0222): the buyer's question here that waits, or the price it got.
  let openQuestion: OpenQuestion | null = null;
  if (user && !isOwner && !isPreview && admin) {
    const [{ data: me }, { data: v }, { data: offers }, { data: question }] = await Promise.all([
      admin.from("profiles").select("full_name, phone").eq("id", user.id).maybeSingle(),
      admin
        .from("visit_requests")
        .select("status, confirmed_slot, proposed_slot")
        .eq("listing_id", l.id)
        .eq("buyer_id", user.id)
        .in("status", ["requested", "proposed", "confirmed"])
        .maybeSingle(),
      admin
        .from("price_offers")
        .select("status, amount, counter_amount, expires_at")
        .eq("listing_id", l.id)
        .eq("buyer_id", user.id)
        .order("created_at", { ascending: false })
        .limit(10),
      l.price_on_request
        ? admin
            .from("price_questions")
            .select("status, answer_price")
            .eq("listing_id", l.id)
            .eq("buyer_id", user.id)
            .in("status", ["open", "answered"])
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    if (question?.status === "answered" && Number(question.answer_price) > 0) {
      openQuestion = { status: "answered", price: Number(question.answer_price) };
    } else if (question?.status === "open") {
      openQuestion = { status: "open" };
    }
    offersMade = offers?.length ?? 0;
    const last = offers?.[0];
    const lastStatus = last ? shownStatus({ status: last.status as OfferStatus, expires_at: last.expires_at as string }) : null;
    if (last && (lastStatus === "pending" || lastStatus === "countered" || lastStatus === "accepted")) {
      openOffer = {
        status: lastStatus,
        amount: Number(last.amount),
        counter: last.counter_amount == null ? null : Number(last.counter_amount),
      };
    }
    visitDefaults = { name: (me?.full_name as string | null) ?? "", phone: (me?.phone as string | null) ?? "" };
    if (v) {
      // The moment that matters now: the confirmed one, or the one the seller proposed.
      const slot = (v.status === "proposed" ? v.proposed_slot : v.confirmed_slot) as VisitSlot | null;
      openVisit = {
        status: v.status as VisitStatus,
        when: slot
          ? `${formatDate(`${slot.day}T12:00:00Z`, locale, "weekday")} · ${tRoot(`visits.parts.${slot.part}`)}`
          : null,
      };
    }
  }

  const saved = !!(await savedP).data;

  const [{ data: badge }, { data: attrDefs }, { data: shopRow }] = await sidesP;
  const shop = shopRow as { slug: string; name: string; logo_path: string | null; verified_at: string | null } | null;

  // Only the attributes the seller actually filled, labelled the way the
  // category defines them — a raw jsonb dump ("titre_foncier: true") is not
  // something a buyer should have to decode. The label is the shared
  // `attributes.<field_key>` message when there is one (the stored label is
  // French), and the stored label for anything an admin added since.
  const attrs = (l.attributes ?? {}) as Record<string, unknown>;
  const defList = (attrDefs ?? []) as {
    field_key: string; label: string; unit: string | null;
    options: { value: string; label: string }[] | null;
  }[];
  const defKeys = defList.map((d) => d.field_key);
  const specs = defList
    .map((d) => {
      // An immeuble's flats have their own table below.
      if (d.field_key === UNITS_KEY) return null;
      // The floor and the levels in words: « طابق أرضي », « الطابق الثالث
      // والرابع » beside « دوبلكس », a villa's « زوز طوابق · دوبلكس » — and
      // never an old « 0 » floor on a whole villa (src/lib/listings/levels.ts).
      const fact = levelsFact(d.field_key, attrs, defKeys, langOf(locale), category?.slug);
      if (fact !== undefined) {
        if (fact === null) return null;
        const label = tRoot.has(`attributes.${d.field_key}`) ? tRoot(`attributes.${d.field_key}`) : d.label;
        return { key: d.field_key, label, value: fact };
      }
      const raw = attrs[d.field_key];
      if (raw == null || raw === "" || raw === false) return null;
      const unit = d.unit === "m²" ? tRoot("common.sqm") : d.unit;
      // Rooms are counted the Tunisian way everywhere — S+2 is two rooms besides
      // the living room — and isolated so RTL does not turn « S+2 » into « 2+S ».
      const value =
        d.field_key === "rooms" && /^\d+$/.test(String(raw))
          ? `⁦S+${raw}⁩`
          : raw === true
          ? t("yes")
          : d.options?.find((o) => o.value === String(raw))?.label ??
            (unit
              ? `${/^\d+(\.\d+)?$/.test(String(raw)) ? formatNumber(Number(raw), locale) : raw} ${unit}`
              : String(raw));
      const label = tRoot.has(`attributes.${d.field_key}`)
        ? tRoot(`attributes.${d.field_key}`)
        : d.label;
      return { key: d.field_key, label, value };
    })
    .filter(Boolean) as { key: string; label: string; value: string }[];

  // The three figures a buyer sorts on, in one line under the title.
  const area = Number(attrs.area_sqm);
  const rooms = Number(attrs.rooms);
  const baths = Number(attrs.bathrooms);
  const buildingUnits = parseUnits(attrs[UNITS_KEY]);
  const homes = homesSummary(buildingUnits, langOf(locale));
  const keyFacts: { key: string; Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>; text: React.ReactNode }[] = [
    ...(Number.isFinite(area) && area > 0
      ? [{ key: "area", Icon: Ruler, text: t("areaValue", { area: formatNumber(area, locale) }) }]
      : []),
    ...(Number.isFinite(rooms) && rooms > 0 ? [{ key: "rooms", Icon: BedDouble, text: <Ltr>S+{rooms}</Ltr> }] : []),
    ...(Number.isFinite(baths) && baths > 0
      ? [{ key: "baths", Icon: Bath, text: tRoot("catalogue.specBathrooms", { count: baths }) }]
      : []),
    ...(homes ? [{ key: "units", Icon: Building2, text: homes }] : []),
  ];

  // Structured data. A plain Offer, not the auction-shaped Product with bidding
  // fields that /auctions/[id] emits — this listing has a price, not a bid.
  // The seller's phone is deliberately absent: JSON-LD is the easiest thing on
  // a page to scrape, and the whole point of ContactReveal is that it is not
  // in the markup. Name and description are the seller's own words, in
  // whatever language they wrote them; the category and place follow the page.
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "RealEstateListing",
    // The seller's words without emoji or a phone number (src/lib/seo.ts): the number is behind
    // « Afficher le numéro », and structured data is the first thing a scraper reads.
    name: seoText(l.title) || l.title,
    description: l.description ? clip(seoText(l.description), 500) : undefined,
    url: absoluteUrl(`/${locale}/annonces/${l.id}`),
    ...(l.published_at ? { datePosted: l.published_at } : {}),
    inLanguage: locale,
    // What is offered, where, how big: what an answer engine quotes. A home is an Accommodation
    // (its rooms and surface are schema.org's), anything else a Place; the address is the
    // délégation and the governorate, never the street.
    about: {
      "@type": category?.kind === "residential" ? "Accommodation" : "Place",
      address: {
        "@type": "PostalAddress",
        addressCountry: "TN",
        addressRegion: governorateLabel(l.governorate, locale),
        ...(shownDelegation(l.governorate, l.delegation, locale) ? { addressLocality: shownDelegation(l.governorate, l.delegation, locale) } : {}),
      },
      ...(category?.kind === "residential" && Number.isFinite(area) && area >= 10 ? { floorSize: { "@type": "QuantitativeValue", value: area, unitCode: "MTK" } } : {}),
      ...(category?.kind === "residential" && category.slug !== "immeubles" && Number.isFinite(rooms) && rooms > 0 ? { numberOfRooms: rooms } : {}),
    },
    image: photos.slice(0, 6).map((p) => absoluteUrl(propertyPhotoUrl(p.storage_path))),
    category: category ? categoryLabel(category, locale) : undefined,
    offers: {
      "@type": "Offer",
      url: absoluteUrl(`/${locale}/annonces/${l.id}`),
      priceCurrency: "TND",
      ...(l.price != null && !l.price_on_request ? { price: Number(l.price) } : {}),
      // A rent is per month — said so, or a crawler reads 1 200 TND as the price of a flat.
      ...(rent && l.price != null && !l.price_on_request
        ? {
            priceSpecification: {
              "@type": "UnitPriceSpecification",
              price: Number(l.price),
              priceCurrency: "TND",
              unitCode: "MON",
            },
          }
        : {}),
      availability: "https://schema.org/InStock",
      areaServed: governorateLabel(l.governorate, locale),
      ...(l.expires_at ? { priceValidUntil: l.expires_at.slice(0, 10) } : {}),
    },
  };

  // ── What a rental adds (0166) ─────────────────────────────────────────────
  // Only what the owner said. "Charges : 0" is a statement and is shown; a
  // silence is not turned into a zero, and the move-in total appears only when
  // every part of it is known (src/lib/listings/deal.ts).
  const money = (n: number) => `${formatTND(n, locale)} ${tRoot("common.tnd")}`;
  const moveIn = rent
    ? firstMonthCost({
        price: l.price == null ? null : Number(l.price),
        priceOnRequest: l.price_on_request,
        deposit: l.deposit_amount == null ? null : Number(l.deposit_amount),
        charges: l.charges_amount == null ? null : Number(l.charges_amount),
      })
    : null;
  const rentFacts: { label: string; value: string; strong?: boolean }[] = rent
    ? ([
        l.deposit_amount != null && { label: t("rent.deposit"), value: money(Number(l.deposit_amount)) },
        l.charges_amount != null && {
          label: t("rent.charges"),
          value: Number(l.charges_amount) > 0 ? t("rent.perMonth", { amount: money(Number(l.charges_amount)) }) : t("rent.noCharges"),
        },
        moveIn != null && { label: t("rent.moveIn"), value: money(moveIn), strong: true },
        l.furnished && { label: t("rent.furnished"), value: t(`rent.furnishedValue.${l.furnished}`) },
        l.available_from && {
          label: t("rent.availableFrom"),
          value: formatDate(l.available_from, locale, "medium"),
        },
        l.min_lease_months != null && {
          label: t("rent.minLease"),
          value: t("rent.months", { count: Number(l.min_lease_months) }),
        },
      ].filter(Boolean) as { label: string; value: string; strong?: boolean }[])
    : [];

  // ── The pieces that appear in both layouts ────────────────────────────────
  //
  // A phone reads this page as one column. A desktop should not: a single
  // narrow column leaves half a 1280px screen empty and pushes the price and
  // the seller's number below the fold — the one thing the buyer came for. So
  // the desktop puts them in a card that follows you down the page.
  //
  // Written once and placed twice rather than duplicated by hand. Only one copy
  // is ever visible (the other is display:none at that width).
  // What travels with the link when the annonce is shared: « Villa S+3 ·
  // 450 000 DT · Sfax » — the preview shows the photo, this is what is read.
  const shareWords = shareText({
    title: l.title,
    price: l.price_on_request || l.price == null
      ? t("priceOnRequest")
      : `${formatTND(Number(l.price), locale)} ${rent ? t("tndPerMonth") : tRoot("common.tnd")}`,
    place: governorateLabel(l.governorate, locale),
  });

  const priceBlock = (
    <div>
      {l.price_on_request || l.price == null ? (
        <p className="text-[24px] font-extrabold leading-none text-foreground lg:text-[28px]">{t("priceOnRequest")}</p>
      ) : (
        <p dir="ltr" className="mazed-tabular flex flex-wrap items-baseline gap-x-2 text-start text-[30px] font-extrabold leading-none text-foreground lg:text-[34px]">
          {formatTND(Number(l.price), locale)}
          <span className="text-[13px] font-bold text-muted">{rent ? t("tndPerMonth") : tRoot("common.tnd")}</span>
        </p>
      )}
      {l.negotiable && !l.price_on_request && (
        <p className="mt-1.5 text-[12.5px] text-muted">{t("priceNegotiable")}</p>
      )}
      {rentFacts.length > 0 && (
        <dl className="mt-4 divide-y divide-border rounded-xl bg-surface-2/60 px-3 ring-1 ring-border">
          {rentFacts.map((f) => (
            <div key={f.label} className="flex items-center justify-between gap-3 py-2 text-[12.5px]">
              <dt className="text-muted">{f.label}</dt>
              <dd className={cn("text-end font-bold", f.strong ? "text-foreground" : "text-foreground/90")}>
                {f.value}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );

  // Its seller sees the way to correct it, not « call » and « visit » (0172) —
  // unless an admin has switched editing off.
  const settings = await settingsP;
  const editOn = settings.feature_listing_edit;
  const views = l.view_count ?? 0;
  const showViews = !isPreview && viewsShown(views, settings.listing_views_public_min);

  // « Publier sur nos pages » (0214): an admin who runs the social pages, on any annonce online.
  let feature: {
    open: OpenFeature | null;
    sellerPromotion: SellerPromotion | null;
    sellerTerms: boolean;
    connected: Partial<Record<SocialChannel, boolean>>;
  } | null = null;
  if (user && !isPreview && admin && settings.social_enabled) {
    const session = await getAdminSession();
    if (session.isAdmin && canOpen(session.scopes, "social")) {
      const [{ data: openReqs }, history, accounts] = await Promise.all([
        admin
          .from("social_publication_requests")
          .select("ref, status, channels, initiated_by, consent_version")
          .eq("listing_id", l.id)
          .in("status", OPEN_REQUEST_STATUSES as string[])
          .order("created_at", { ascending: false }),
        isOwner ? Promise.resolve([]) : consentHistory(admin, l.seller_id),
        connectedAccounts(admin, settings.social_mazed_page.trim().replace(/^@/, "")),
      ]);
      // Two lanes (0215): Mazed's ask is the card's; the seller's own keeps its pages.
      type Live = { ref: string; status: string; channels: SocialChannel[]; initiated_by: string | null; consent_version: string | null };
      const live = (openReqs ?? []) as Live[];
      const mazed = live.find((r) => isFeaturedRequest(r));
      const sellers = live.find((r) => !isFeaturedRequest(r));
      feature = {
        open: mazed ? { ref: mazed.ref, status: mazed.status } : null,
        sellerPromotion: sellers ? { ref: sellers.ref, status: sellers.status, channels: sellers.channels } : null,
        sellerTerms: isOwner || termsCoverFeaturing(currentConsents(history).terms),
        connected: {
          facebook_mazed: !!accounts.facebook_mazed,
          facebook_page: !!accounts.facebook_page,
          instagram: !!accounts.instagram,
          tiktok: !!accounts.tiktok,
        },
      };
    }
  }
  const featureCard = feature ? (
    <FeatureOnPages
      listingId={l.id}
      open={feature.open}
      sellerPromotion={feature.sellerPromotion}
      sellerTerms={feature.sellerTerms}
      connected={feature.connected}
      hasPhotos={photos.length > 0}
    />
  ) : null;
  const reactivity = await reactivityP;
  // « Simulez votre crédit »: a sale with a price, above the minimum worth a loan.
  const creditOn =
    settings.feature_credit_simulator &&
    !rent &&
    !l.price_on_request &&
    l.price != null &&
    Number(l.price) >= Math.max(1, settings.credit_min_price);
  // « Proposer un prix »: where the console lets this annonce take offers (a negotiable sale by default).
  const offersOn =
    !isOwner &&
    !isPreview &&
    settings.feature_offers &&
    takesOffers(
      { ...l, price: l.price == null ? null : Number(l.price) },
      { onlyNegotiable: settings.offers_only_negotiable, rent: settings.offers_rent },
    );

  const ownerCard =
    isOwner && editOn && isEditable(l) ? (
      <div>
        <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-muted">{t("yourListing")}</p>
        <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{t("yourListingHint")}</p>
        <Link
          href={`/annonces/nouvelle?edit=${l.id}` as never}
          className="mazed-btn-luxe tap-target mt-3 flex h-11 w-full items-center justify-center gap-2 text-[13.5px]"
        >
          <PencilLine className="size-4" /> {t("editYourListing")}
        </Link>
        <Link href={"/account/listings" as never} className="mt-2 block text-center text-[12.5px] font-bold text-muted hover:text-foreground">
          {t("yourListings")}
        </Link>
      </div>
    ) : null;

  // Who to call, and how. Chrome-less: the phone column puts it in a card
  // under the price, the desktop in the floating card beside the photos.
  const sellerBlock = (
    <div>
      <div className="flex items-center gap-3">
        {shop ? (
          <Link href={`/agences/${shop.slug}` as never} className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-surface-2 ring-1 ring-border">
            {shop.logo_path ? (
              // eslint-disable-next-line @next/next/no-img-element -- the shop's logo
              <img src={propertyPhotoUrl(shop.logo_path, { transform: { width: 100, quality: 75 } })} alt="" className="size-full object-cover" />
            ) : (
              <Store className="size-5 text-muted" />
            )}
          </Link>
        ) : (
          // An initial, not a photo: Mazed Immo has no avatars bucket, and an empty
          // frame reads as a broken page rather than as "no picture".
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-surface-2 text-[16px] font-extrabold text-muted ring-1 ring-border">
            {(l.contact_name ?? "?").trim().charAt(0).toUpperCase() || "?"}
          </span>
        )}

        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-muted">
            {shop ? t("shopLabel") : t("seller")}
          </div>
          <div className="flex items-center gap-1.5">
            {shop ? (
              <Link href={`/agences/${shop.slug}` as never} dir="auto" className="truncate text-[15px] font-bold text-foreground hover:underline">
                {shop.name}
              </Link>
            ) : (
              <span dir="auto" className="truncate text-[15px] font-bold text-foreground">
                {l.contact_name ?? t("privateSeller")}
              </span>
            )}
            {/* A tick, not a second "vérifié" chip — that claim is already made
                at the top of the page. Here it answers the question being asked
                at this exact moment: do I call? */}
            {(shop ? !!shop.verified_at : badge === true) && (
              <BadgeCheck className="size-4 shrink-0 text-foreground" strokeWidth={2.4} aria-label={shop ? t("verifiedShop") : t("verifiedSeller")} />
            )}
          </div>
          {shop && l.contact_name && <div dir="auto" className="truncate text-[12px] text-muted">{l.contact_name}</div>}
          {reactivity?.reactive && <div className="mt-1"><ReactiveBadge reactivity={reactivity} /></div>}
        </div>

        <FavoriteButton listingId={l.id} initialSaved={saved} loggedIn={user !== null} className="ring-1 ring-border" />
      </div>

      <div className="mt-4">
        <ContactReveal listingId={l.id} showPhone={l.show_phone} />
        {/* « Demander le prix » (0222): where the price is « sur demande », asking it is one tap. */}
        {!isOwner && !isPreview && l.price_on_request && (
          <PriceQuestion
            listingId={l.id}
            reference={(l.reference as string | null) ?? null}
            rent={rent}
            loggedIn={!!user}
            defaultName={visitDefaults.name}
            defaultPhone={visitDefaults.phone}
            open={openQuestion}
          />
        )}
        {!isOwner && !isPreview && (
          <VisitRequest listingId={l.id} loggedIn={!!user} defaultName={visitDefaults.name} defaultPhone={visitDefaults.phone} open={openVisit} />
        )}
        {offersOn && (
          <PriceOffer
            listingId={l.id}
            price={Number(l.price)}
            loggedIn={!!user}
            defaultName={visitDefaults.name}
            defaultPhone={visitDefaults.phone}
            open={openOffer}
            left={settings.offers_max_per_listing - offersMade}
          />
        )}
        {!isPreview && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <ShareButton title={l.title} text={shareWords} />
            <CompareToggle listingId={l.id} variant="pill" />
          </div>
        )}
      </div>
      {shop && (
        <Link href={`/agences/${shop.slug}` as never} className="mt-3 block text-center text-[12.5px] font-bold text-foreground underline-offset-4 hover:underline">
          {t("seeShop")}
        </Link>
      )}
    </div>
  );

  const safetyNote = (
    <section className="flex items-start gap-2.5 rounded-2xl bg-surface-2 p-4 ring-1 ring-border">
      <ShieldAlert className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
      <div>
        <p className="text-[12.5px] leading-relaxed text-muted">{t("safetyNote")}</p>
        {/* Only a live annonce can be reported, and never by its own seller. */}
        {!isPreview && !isOwner && <ReportListing listingId={l.id} />}
      </div>
    </section>
  );

  const place = governorateLabel(l.governorate, locale);
  const delegation = shownDelegation(l.governorate, l.delegation, locale);
  // An old free-text délégation off the list reads as the quartier it was.
  const quarter = l.address ?? (l.delegation && !canonicalDelegation(l.governorate, l.delegation) ? l.delegation : null);

  return (
    <main className="mx-auto max-w-[var(--max-w-wide)] pb-16 lg:px-8">
      <script
        type="application/ld+json"
        // jsonLdSafe: the title and description are the seller's words, and a
        // « </script> » in them must not end this tag (src/lib/jsonld.ts).
        dangerouslySetInnerHTML={{ __html: jsonLdSafe(jsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdSafe(
            breadcrumbLd([
              { name: tRoot("nav.home"), url: absoluteUrl(`/${locale}`) },
              { name: tRoot("catalogue.breadcrumb"), url: absoluteUrl(`/${locale}/annonces`) },
              { name: place, url: absoluteUrl(`/${locale}/annonces?gov=${encodeURIComponent(l.governorate)}`) },
              { name: l.title, url: absoluteUrl(`/${locale}/annonces/${l.id}`) },
            ]),
          ),
        }}
      />
      {/* Renders nothing; reports from the browser that this page was really
          looked at, rather than merely prefetched. */}
      {/* A seller looking at their own draft is not a view. */}
      {!isPreview && (
        <ViewTracker listingId={l.id} deal={l.deal_type} category={category?.slug ?? null} governorate={l.governorate} shopId={l.shop_id} />
      )}

      {isPreview && (
        <div className="mx-4 mt-3 rounded-2xl border border-dashed border-border bg-surface-2 px-4 py-3 lg:mx-0">
          <p className="text-[12.5px] font-bold text-foreground">
            {t("previewTitle", {
              status: t.has(`previewStatus.${l.status}`)
                ? t(`previewStatus.${l.status}`)
                : l.status,
            })}
          </p>
          <p className="mt-1 text-[12px] leading-relaxed text-muted">
            {l.status === "rejected" && l.rejection_reason
              ? t("previewBodyRejected", { reason: l.rejection_reason })
              : t("previewBody")}
          </p>
          <Link
            href={"/account/listings" as never}
            className="mt-2 inline-flex text-[12.5px] font-bold text-foreground underline-offset-4 hover:underline"
          >
            {t("manageListings")}
          </Link>
        </div>
      )}

      {/* Where this page sits — a desktop reads it; a phone has the back button. */}
      <nav aria-label={tRoot("catalogue.breadcrumb")} className="hidden pt-5 lg:block">
        <ol className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted">
          <li><Link href="/" className="hover:text-foreground">{tRoot("nav.home")}</Link></li>
          <li aria-hidden><ChevronRight className="size-3.5 rtl:-scale-x-100" /></li>
          <li><Link href="/annonces" className="hover:text-foreground">{tRoot("catalogue.breadcrumb")}</Link></li>
          <li aria-hidden><ChevronRight className="size-3.5 rtl:-scale-x-100" /></li>
          <li><Link href={`/annonces?gov=${encodeURIComponent(l.governorate)}` as never} className="hover:text-foreground">{place}</Link></li>
          <li aria-hidden><ChevronRight className="size-3.5 rtl:-scale-x-100" /></li>
          <li dir="auto" className="max-w-[40ch] truncate font-semibold text-foreground" aria-current="page"><LtrNumbers text={l.title} /></li>
        </ol>
      </nav>

      {/* ── The photos ── a swipe carousel on a phone, a mosaic on a desktop; a tap on either opens them full screen. */}
      {photos.length > 0 && (
        <div className="lg:mt-4">
          <div className="lg:hidden">
            <PhonePhotos photos={photos} alt={l.title} hiddenAt={LG_UP} listingId={l.id} />
          </div>
          <GalleryMosaic photos={photos} alt={l.title} listingId={l.id} />
        </div>
      )}

      <div className="mt-5 lg:mt-8 lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-12">
        {/* ── Left: the thing being sold ── */}
        <div className="min-w-0 px-4 lg:px-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-extrabold",
                rent ? "bg-foreground text-[var(--background)]" : "bg-surface-2 text-foreground ring-1 ring-border",
              )}
            >
              {rent ? t("forRent") : t("forSale")}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-bold text-muted ring-1 ring-border">
              <Home className="size-3" aria-hidden />
              {category ? categoryLabel(category, locale) : t("categoryFallback")}
            </span>
            {reserved && (
              <span className="inline-flex items-center rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-extrabold text-amber-700 ring-1 ring-amber-500/30">
                {t("reserved")}
              </span>
            )}
            {badge === true && !shop && (
              <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-extrabold text-foreground ring-1 ring-border">
                <BadgeCheck className="size-3.5" strokeWidth={2.4} aria-hidden /> {t("verifiedSeller")}
              </span>
            )}
            {l.team_confirmed_at && settings.prospect_show_badge && (
              <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-extrabold text-foreground ring-1 ring-border">
                <BadgeCheck className="size-3.5" strokeWidth={2.4} aria-hidden /> {t("teamConfirmed")}
              </span>
            )}
          </div>

          {/* break-words: a title can arrive as one unbroken string. */}
          <h1 dir="auto" className="mazed-h2 mt-3 break-words text-[24px] text-foreground lg:text-[30px]">
            <LtrNumbers text={l.title} />
          </h1>

          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted">
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" aria-hidden /> {place}
              {delegation ? ` · ${delegation}` : ""}
              {quarter ? ` · ${quarter}` : ""}
            </span>
            {l.published_at && (
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3.5" aria-hidden />
                {t("publishedOn", { date: formatDate(l.published_at, locale, "short") })}
              </span>
            )}
            {/* How many looked, once it is a number that says « people look here »:
                below the console's threshold, « 3 vues » would say the opposite. */}
            {showViews && (
              <span className="mazed-tabular inline-flex items-center gap-1" title={t("viewsTitle")}>
                <Eye className="size-3.5" aria-hidden />
                {t("viewsPublic", { count: views })}
              </span>
            )}
            {/* Printed where a buyer will find it when they call: "je vous
                appelle pour la MZ-00042". A uuid cannot be read down a phone
                line, and property here is sold by telephone. */}
            {l.reference && (
              <span
                className="mazed-tabular inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-[12px] font-semibold tracking-wide text-foreground ring-1 ring-border"
                title={t("referenceTitle")}
              >
                <Hash className="size-3" aria-hidden />
                <Ltr>{l.reference}</Ltr>
              </span>
            )}
          </div>

          {/* The figures a buyer sorts on, before anything else. */}
          {keyFacts.length > 0 && (
            <ul className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-y border-border py-3 text-[14px] font-bold text-foreground">
              {keyFacts.map((f) => (
                <li key={f.key} className="mazed-tabular inline-flex items-center gap-2">
                  <f.Icon className="size-[18px] text-muted" strokeWidth={2} aria-hidden />
                  {f.text}
                </li>
              ))}
            </ul>
          )}

          {/* On a phone the price and the seller sit here, in reading order.
              On a desktop they are in the floating card instead. */}
          <div className="mt-5 lg:hidden">{priceBlock}</div>
          <div id={CONTACT_CARD_ID} className="mt-5 rounded-2xl border border-border bg-surface p-4 lg:hidden">
            {ownerCard ?? sellerBlock}
          </div>
          {/* Not in the floating card: it is sticky, and taller than a laptop's screen with this under it. */}
          {featureCard}

          {specs.length > 0 && (
            <section className="mt-8">
              <h2 className="mazed-h2 text-[18px] text-foreground">{t("specsTitle")}</h2>
              <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {specs.map((s) => {
                  const Icon = FACT_ICONS[s.key] ?? CheckCircle2;
                  return (
                    <div key={s.key} className="flex min-w-0 items-center gap-3 rounded-2xl bg-surface p-3 ring-1 ring-border">
                      <span className="inline-grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-foreground">
                        <Icon className="size-4" strokeWidth={2} aria-hidden />
                      </span>
                      <div className="min-w-0">
                        <dt className="truncate text-[11px] uppercase tracking-[0.08em] text-muted">{s.label}</dt>
                        <dd className="break-words text-[14px] font-bold text-foreground">{s.value}</dd>
                      </div>
                    </div>
                  );
                })}
              </dl>
            </section>
          )}

          {/* An immeuble: how many flats of which size, the shops, which are rented (0232). */}
          {buildingUnits.length > 0 && (
            <section className="mt-8">
              <h2 className="mazed-h2 text-[18px] text-foreground">{t("buildingTitle")}</h2>
              <p className="mt-1 text-[13px] text-muted">{unitsSummary(buildingUnits, langOf(locale))}</p>
              <div className="mt-3 overflow-hidden rounded-2xl bg-surface ring-1 ring-border">
                <table className="w-full text-start text-[14px]">
                  <thead className="bg-surface-2 text-[11px] uppercase tracking-[0.08em] text-muted">
                    <tr>
                      <th scope="col" className="px-3 py-2 text-start font-bold">{t("buildingKind")}</th>
                      <th scope="col" className="px-3 py-2 text-start font-bold">{t("buildingCount")}</th>
                      <th scope="col" className="px-3 py-2 text-start font-bold">{t("buildingArea")}</th>
                      <th scope="col" className="px-3 py-2 text-start font-bold">{t("buildingStatus")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {buildingUnits.map((u, i) => (
                      <tr key={i} className="border-t border-border">
                        <th scope="row" className="px-3 py-2.5 text-start font-bold text-foreground">{unitTypeWords(u.type, langOf(locale))}</th>
                        <td className="mazed-tabular px-3 py-2.5 font-bold text-foreground">{u.count}</td>
                        <td className="mazed-tabular px-3 py-2.5 text-muted">{u.area != null ? t("areaValue", { area: formatNumber(u.area, locale) }) : "—"}</td>
                        <td className="px-3 py-2.5 text-muted">{u.status ? unitStatusWords(u.status, langOf(locale)) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {l.description && (
            <section className="mt-8">
              <h2 className="mazed-h2 text-[18px] text-foreground">{t("descriptionTitle")}</h2>
              {/* Sellers paste links, and a URL is one unbreakable word. With
                  nothing to break it, the paragraph sets its own minimum
                  width and pushes the whole page sideways. `anywhere` breaks
                  it and, unlike `break-word`, also stops it inflating the
                  column's min-content width inside the grid. */}
              <p dir="auto" className="mt-3 max-w-prose whitespace-pre-line text-[15px] leading-relaxed text-foreground/85 [overflow-wrap:anywhere]">
                <LtrNumbers text={l.description} />
              </p>
            </section>
          )}

          {/* Where it is (0212): a circle round the quarter, or the pin and the way there. */}
          {settings.feature_listing_map && l.lat != null && l.lng != null && (
            <section className="mt-8">
              <h2 className="mazed-h2 text-[18px] text-foreground">{tRoot("listingMap.pageTitle")}</h2>
              <div className="mt-3">
                <Optional name="listing-map">
                  <ListingMap point={{ lat: Number(l.lat), lng: Number(l.lng) }} exact={!!l.location_exact} radiusM={settings.map_approx_radius_m} />
                </Optional>
              </div>
            </section>
          )}

          {creditOn && (
            <CreditSimulator
              listingId={l.id}
              price={Number(l.price)}
              defaults={{
                ratePercent: settings.credit_rate_percent,
                years: settings.credit_years,
                downPercent: settings.credit_down_percent,
              }}
            />
          )}

          {/* An advertising space, once the annonce has been read: below its
              description, never in the seller's card. Not on a seller's own
              preview — nobody the advertiser pays to reach sees it. */}
          {!isPreview && (
            <Suspense fallback={null}>
              <AdSlot placement="listing" className="mt-8" sizes="(min-width: 1024px) 760px, 100vw" />
            </Suspense>
          )}

          <div className="mt-8 lg:hidden">{safetyNote}</div>

          <div className="mt-6">
            <Link
              href={"/annonces" as never}
              className="text-[13px] font-bold text-foreground underline-offset-4 hover:underline"
            >
              {t("backToCatalogue")}
            </Link>
          </div>
        </div>

        {/* ── Right: what you do about it. It follows you down the page because
               the decision to call is made while reading the caractéristiques,
               not after scrolling back up to find the button. ── */}
        <aside className="hidden lg:sticky lg:top-[calc(var(--desktop-nav-h)+1.5rem)] lg:block">
          <div className="mazed-float p-5">
            {priceBlock}
            <div className="mt-5 border-t border-border pt-5">{ownerCard ?? sellerBlock}</div>
          </div>
          <div className="mt-4">{safetyNote}</div>
        </aside>
      </div>

      {/* Below both columns, full width: reaching the end of an annonce used to
          be a dead end, with the back link as the only way on. */}
      {/* Streamed: the annonce shows without waiting for its neighbours (2026-11-25). */}
      <Suspense fallback={null}>
        <RelatedListings
          listingId={l.id}
          categoryId={category?.id ?? null}
          categoryKind={category?.kind ?? null}
          governorate={l.governorate}
          price={l.price == null ? null : Number(l.price)}
          attributes={l.attributes}
          dealType={asDealType(l.deal_type)}
          locale={locale}
        />
      </Suspense>

      {/* Not quite it? A demande like this annonce — its deal, type, place and
          a budget a little above its price — and the next one comes to you. */}
      {settings.feature_requests && settings.requests_cta_listing && !isOwner && !isPreview && (
        <div className="mt-8 px-4 lg:px-0">
          <DemandeLine
            href={requestHrefFromListing(
              {
                deal: asDealType(l.deal_type),
                categorySlug: category?.slug ?? null,
                governorate: l.governorate,
                price: l.price == null ? null : Number(l.price),
                priceOnRequest: !!l.price_on_request,
              },
              settings.requests_listing_margin,
            )}
            via="listing"
            title={t("demandeTitle")}
            body={t("demandeBody")}
          />
        </div>
      )}

      {/* « Guides utiles » (0208): how to buy or rent this kind of property,
          picked by the deal and the category. Nothing while no guide is online. */}
      <div className="px-4 lg:px-0">
        <Suspense fallback={null}>
          <GuidesStrip deal={asDealType(l.deal_type)} categorySlug={category?.slug ?? null} via="annonce" />
        </Suspense>
      </div>

      {/* On a phone the seller card sits under the photo, the title and the
          price — below the first screen. This keeps the number one tap away.
          Only where there is a number to give, and never to its own seller. */}
      {!isOwner && !isPreview && l.show_phone && (
        <StickyContact
          listingId={l.id}
          watchId={CONTACT_CARD_ID}
          price={
            l.price_on_request || l.price == null
              ? t("priceOnRequest")
              : `${formatTND(Number(l.price), locale)} ${rent ? t("tndPerMonth") : tRoot("common.tnd")}`
          }
        />
      )}
    </main>
  );
}
