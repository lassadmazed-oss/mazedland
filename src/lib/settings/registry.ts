/**
 * Every setting an admin changes in /admin/settings, in one list.
 *
 * Adding a setting is one entry here plus its label and hint under
 * `settingsRegistry.<key>` in both message files. The console lists it, the
 * API checks it against this definition, and `getSettings()` hands it to the
 * code that applies it with this default when nothing is stored. Keys that
 * existed before this list (payee, company, free places, banned words, AI,
 * social) keep their names, so what was saved stays saved.
 *
 * `client: true` sends the value to every page (feature switches the browser
 * applies, limits a form enforces before sending). Never on a secret.
 */
import type { SettingDef, ValueOf } from "./define";
import { GA_ID_PATTERN } from "@/lib/analytics/ga";
import { ASK_AGENCY_AR, ASK_AGENCY_FR, ASK_AR, ASK_FR, CONFIRM_AR, CONFIRM_FR, SMS_AR, SMS_FR } from "@/lib/prospection/templates";

export const SETTINGS = {
  // ── Features: each one switched off disappears from the site and its API
  //    refuses, without touching what already exists (a visit already asked
  //    stays in « Mes visites », a placement already bought runs its course).
  feature_visits: { group: "features", type: "bool", default: true, client: true },
  // « Proposer un prix » (0211): a buyer's offer below the asking price, which
  // the seller accepts, refuses or answers once (src/lib/offers.ts).
  feature_offers: { group: "features", type: "bool", default: true, client: true },
  // « Demander le prix » on an annonce « sur demande » (0222): the buyer asks,
  // the seller hears it by SMS and answers with the price.
  feature_price_questions: { group: "features", type: "bool", default: true, client: true },
  feature_compare: { group: "features", type: "bool", default: true, client: true },
  feature_requests: { group: "features", type: "bool", default: true, client: true, href: "/admin/demandes" },
  feature_pro_signup: { group: "features", type: "bool", default: true, client: true, href: "/admin/agences" },
  // Opening an agence asks for its plan and the plan's receipt in the same
  // form, sent as one request the console decides whole (the owner,
  // 2026-10-31). Off: the agence alone, its plan chosen and paid after.
  feature_pro_signup_plan: { group: "features", type: "bool", default: true, href: "/admin/agences" },
  feature_promos: { group: "features", type: "bool", default: true, client: true, href: "/admin/offres" },
  social_enabled: { group: "features", type: "bool", default: true, href: "/admin/social" },
  ai_enabled: { group: "features", type: "bool", default: true },
  // « Décrivez votre bien en une phrase » at the top of the form: the assistant
  // fills the steps from one sentence. Off until the owner turns it on
  // (asked 2026-10-31).
  feature_publish_ai_fill: { group: "features", type: "bool", default: false, client: true },
  // The microphone of « Publier en parlant », in the page's language.
  feature_ai_voice: { group: "features", type: "bool", default: true, client: true },
  // Where an annonce is, on a map (0212): the optional pin in the form and the
  // map on the annonce page. Off: neither shows; the pins stay stored.
  feature_listing_map: { group: "features", type: "bool", default: true, client: true },
  // « Carte » in the catalogue (?vue=carte): the search as price bubbles on a
  // map, with the annonces in its frame beside it.
  feature_catalogue_map: { group: "features", type: "bool", default: true, client: true },
  // « Quartier » in the form suggests the délégation's quartiers (OpenStreetMap,
  // src/lib/geo/quartiers.ts), and picking one fills an empty délégation. Off:
  // the field is plain text again.
  feature_quartier_suggestions: { group: "features", type: "bool", default: true, client: true },
  // « Publier en parlant » (version B): an annonce made in a conversation, voice
  // first. Off until the owner turns it on (asked 2026-10-31).
  feature_publish_chat: { group: "features", type: "bool", default: false, client: true },
  // « Vendre » opens version B instead of the form (the form stays one tap away).
  publish_chat_default: { group: "features", type: "bool", default: false },
  feature_listing_edit: { group: "features", type: "bool", default: true, client: true, href: "/admin/annonces?status=edits" },
  feature_reports: { group: "features", type: "bool", default: true, client: true },
  feature_price_help: { group: "features", type: "bool", default: true, client: true },
  feature_watermark: { group: "features", type: "bool", default: true, client: true },
  feature_natural_search: { group: "features", type: "bool", default: true },
  // A microphone in the search boxes (P5): spoken words fill the box, then search.
  feature_voice_search: { group: "features", type: "bool", default: true, client: true },
  // « Installer l'app » in the public header (the console always has its own).
  feature_install_button: { group: "features", type: "bool", default: true, client: true },
  // « Installez l'app Mazed », a sheet with the steps of the visitor's phone (2026-11-25):
  // for the visitors who came from an ad or a social post, or every phone when switched on;
  // after so many seconds, once a day at most, so many times in all.
  install_sheet_enabled: { group: "features", type: "bool", default: true, client: true },
  // The installed app (on the phone or tablet home screen) does not zoom when pinched or
  // double-tapped; a browser tab still does (src/lib/appZoom.ts, the owner 2026-12-06).
  app_no_zoom: { group: "features", type: "bool", default: true, client: true },
  // Inside Facebook / Instagram / Messenger / TikTok: « open it in your browser » first
  // (src/components/layout/install/InstallGuide.tsx), once a visit, this many times a week.
  install_open_browser_enabled: { group: "features", type: "bool", default: true, client: true },
  install_open_browser_max_week: { group: "features", type: "int", default: 2, min: 1, max: 14, choices: [1, 2, 3, 5, 7], client: true },
  install_sheet_all_phones: { group: "features", type: "bool", default: false, client: true },
  install_sheet_delay_seconds: { group: "features", type: "int", default: 3, min: 0, max: 30, unit: "seconds", choices: [0, 3, 6, 10, 20], client: true },
  install_sheet_max_shows: { group: "features", type: "int", default: 3, min: 1, max: 20, choices: [1, 2, 3, 5, 10], client: true },
  // « Partager » on every annonce: the phone's share sheet, else WhatsApp, Facebook, copy.
  feature_share: { group: "features", type: "bool", default: true, client: true },
  feature_arabic_redirect: { group: "features", type: "bool", default: true, client: true },
  feature_whatsapp: { group: "features", type: "bool", default: true, client: true },
  // Advertising spaces sold to companies (0177), managed in /admin/publicites.
  feature_ads: { group: "features", type: "bool", default: true, href: "/admin/publicites" },
  // Promoters' projects and their units (0179): the « Projets » tab and pages.
  feature_projects: { group: "features", type: "bool", default: true, client: true, href: "/admin/agences" },
  // What a period brought to an agence's annonces (0183): the « Rapports » tab.
  feature_pro_reports: { group: "features", type: "bool", default: true },
  // « Agences recommandées » above the catalogue's annonces: the open agences whose
  // running plan is big enough (agency_strip_min_quota), in an order that turns
  // each day (src/lib/pro/featured.ts).
  feature_agency_strip: { group: "features", type: "bool", default: true, href: "/admin/agences" },
  // « Agence réactive »: the badge an agence earns by answering its visit
  // requests fast (src/lib/pro/reactivity.ts). Off: no badge anywhere.
  feature_agency_reactive: { group: "features", type: "bool", default: true, href: "/admin/agences" },
  // « Agences fondatrices : X places sur 10 » on the Pro page: the places the
  // console has not yet given a free period to (src/lib/pro/founding.ts).
  feature_founding_counter: { group: "features", type: "bool", default: true, href: "/admin/agences" },
  // « Ouvrir » on an agence with no plan gives it the founding offer by itself while places last;
  // off: such an agence must pay (or be given its period by hand) before it opens.
  feature_founding_auto: { group: "features", type: "bool", default: true, href: "/admin/agences" },
  // « Importer plusieurs annonces » in the agence's dashboard: a CSV (or lines
  // pasted from Excel) becomes drafts (src/lib/listings/importRows.ts).
  feature_listing_import: { group: "features", type: "bool", default: true },
  // « Simulez votre crédit » on an annonce for sale (src/lib/credit.ts).
  feature_credit_simulator: { group: "features", type: "bool", default: true },
  // The admins hear of a crash in production the first time it happens (0185).
  feature_error_alerts: { group: "features", type: "bool", default: true, href: "/admin/activity?type=error" },
  // « Le marché en chiffres » (/marche): the site's own figures, public —
  // asking prices, supply and demand by governorate (src/lib/market/stats.ts).
  // Off: the page answers 404 and every link to it disappears.
  public_stats_enabled: { group: "features", type: "bool", default: true },
  // « Guides » (0208): the articles written in /admin/contenu and read on
  // /guides. Off: the pages answer not found, the footer link and the
  // « Guides utiles » strips go; what is written stays in the console.
  guides_enabled: { group: "features", type: "bool", default: true, href: "/admin/contenu" },
  // « Aide à la rédaction » in the guide editor: the AI drafts a section the
  // editor reads and changes. Nothing it writes is published by itself.
  guides_ai_assist: { group: "features", type: "bool", default: true, href: "/admin/contenu" },

  // ── Home page: the rails of annonces and the ads move by themselves.
  home_rail_autoplay: { group: "home", type: "bool", default: true, client: true },
  home_rail_seconds: { group: "home", type: "int", default: 5, min: 3, max: 15, unit: "seconds", client: true },
  // How many annonces a rail holds — the limit of its query — and which rails
  // there are. A rail switched off is neither queried nor shown; one with
  // fewer than three annonces hides itself either way (src/lib/home/rails.ts).
  home_rail_size: { group: "home", type: "int", default: 12, min: 4, max: 24 },
  // « Les annonces par gouvernorat » under the search (HomeMap): Tunisia by
  // governorate with each one's count; shown from so many annonces online,
  // and a governorate gets its circle from so many of its own.
  home_map_enabled: { group: "home", type: "bool", default: true },
  home_map_min_total: { group: "home", type: "int", default: 10, min: 0, max: 3000, choices: [0, 10, 20, 50, 100, 200, 500, 1000, 2000, 3000] },
  home_map_min_count: { group: "home", type: "int", default: 1, min: 1, max: 20, choices: [1, 2, 3, 5] },
  home_rail_featured: { group: "home", type: "bool", default: true, href: "/admin/home" },
  home_rail_most_viewed: { group: "home", type: "bool", default: true },
  home_rail_new: { group: "home", type: "bool", default: true },
  home_rail_rent: { group: "home", type: "bool", default: true },
  home_rail_deals: { group: "home", type: "bool", default: true },
  home_rail_appartements: { group: "home", type: "bool", default: true },
  home_rail_villas: { group: "home", type: "bool", default: true },
  home_rail_maisons: { group: "home", type: "bool", default: true },
  home_rail_terrain: { group: "home", type: "bool", default: true },
  home_rail_explore: { group: "home", type: "bool", default: true },
  ads_rotate_seconds: { group: "home", type: "int", default: 6, min: 3, max: 30, unit: "seconds", client: true },
  // Off: the banners always turn (asked 2026-11-01). On: they hold still under
  // the pointer, the keyboard, or a device asking for reduced motion.
  ads_rotate_pause: { group: "home", type: "bool", default: false, client: true },

  // ── Moderation: how much of the site runs by itself.
  free_listing_limit: { group: "moderation", type: "int", default: 2, min: 0, max: 50 },
  moderation_auto_publish: { group: "moderation", type: "bool", default: true },
  moderation_min_photos: { group: "moderation", type: "int", default: 3, min: 0, max: 12, unit: "photos", client: true },
  moderation_report_threshold: { group: "moderation", type: "int", default: 3, min: 1, max: 50 },
  moderation_banned_words: { group: "moderation", type: "list", default: [], maxItems: 200, maxLen: 40, lower: true },
  // A pin added to or moved on an annonce online goes live at once (on): it
  // changes no word, price or photo the moderation read. Off: it waits for an
  // admin like any edit, and the annonce is offline until then (0172).
  map_pin_live_without_review: { group: "moderation", type: "bool", default: true },

  // ── Publication.
  listing_default_days: { group: "publication", type: "int", default: 30, min: 1, max: 365, unit: "days" },
  listing_max_photos: { group: "publication", type: "int", default: 12, min: 1, max: 30, unit: "photos", client: true },
  // « Prix sur demande » in the form, for a sale and for a rent (the owner,
  // 2026-11-13: some sellers want to be asked). Off: the seller types a price;
  // the annonces already « sur demande » stay as they are.
  price_on_request_sale: { group: "publication", type: "bool", default: true, client: true },
  price_on_request_rent: { group: "publication", type: "bool", default: true, client: true },
  // The full-screen gallery's zoom (the owner, 2026-11-05): on or off, and how
  // many times a photo grows. Uploads are 1600 px long, so past 3 it blurs.
  gallery_zoom: { group: "publication", type: "bool", default: true, client: true },
  gallery_zoom_max: { group: "publication", type: "int", default: 3, min: 2, max: 4, choices: [2, 3, 4], client: true },
  // How sharp a photo is asked for on a phone, in pixels per CSS pixel (src/lib/photoDensity.ts,
  // 2026-12-06, the owner: « التصاور رزينة »). At 2 a home card gets the 640 px file instead of
  // the 1080 px one and the annonce's photo the 1080 instead of the 1600; at 3 no phone is capped.
  // The full-screen gallery and its zoom always get the largest.
  photo_max_density: { group: "publication", type: "number", default: 2, min: 2, max: 3, step: 0.5, choices: [2, 2.5, 3], client: true },
  // An annonce's views (distinct visitors, the seller left out) on its page, from this many on;
  // below, « 3 vues » would tell a buyer the site is empty. 0: never; 1: always.
  listing_views_public_min: { group: "publication", type: "int", default: 50, min: 0, max: 1000, choices: [0, 1, 20, 50, 100, 200] },
  catalogue_page_size: { group: "publication", type: "int", default: 24, min: 12, max: 60 },
  // How many annonces side by side on a phone's catalogue: one, with big
  // photos (Idealista, Rightmove), or two, denser (Tayara). Tablets and up
  // always lay out three or four.
  // Two annonces per line on a phone (the owner, 2026-11-25, from his phone: « 2 boxes per line
  // not one »): the catalogue, the favourites and an agence page. 1 brings back one big photo.
  catalogue_phone_columns: { group: "publication", type: "int", default: 2, min: 1, max: 2, choices: [1, 2] },
  // The catalogue's order (2026-11-28, the owner: « each new annonce that goes up shows first, at the
  // top of the list, and the next one, and the next »). On: the list is newest first and the annonces
  // « à la une » (promo_top_listed: « Top de la recherche », sold or granted) get a strip of their own
  // above it, up to catalogue_top_strip_max. Off: they lead the list itself, as before.
  catalogue_top_strip: { group: "publication", type: "bool", default: true },
  catalogue_top_strip_max: { group: "publication", type: "int", default: 4, min: 1, max: 12, choices: [2, 3, 4, 6, 8] },
  // « Position approximative » (the default): visitors see a circle of this
  // radius, which holds the house without pointing at it (src/lib/geo).
  // On the catalogue map, an annonce without a pin stands in its délégation,
  // drawn as a zone (on); off, only the annonces with a pin are on the map.
  map_show_without_pin: { group: "publication", type: "bool", default: true },
  // The most annonces one map shows; past it, the newest.
  catalogue_map_max: { group: "publication", type: "int", default: 1000, min: 100, max: 3000, choices: [500, 1000, 2000, 3000] },
  map_approx_radius_m: { group: "publication", type: "int", default: 500, min: 200, max: 2000, unit: "meters", choices: [300, 500, 800, 1000, 1500], client: true },
  // A project goes public only while its agence has a running plan.
  projects_need_plan: { group: "publication", type: "bool", default: true },
  projects_max_units: { group: "publication", type: "int", default: 300, min: 10, max: 2000 },
  // The same agence plan can be renewed only this many days before it ends (planChange.ts).
  plan_renew_days: { group: "publication", type: "int", default: 5, min: 1, max: 30, unit: "days", choices: [3, 5, 7, 15] },
  // The most lines one imported file may hold.
  import_max_rows: { group: "publication", type: "int", default: 60, min: 5, max: 300, choices: [30, 60, 120, 300] },
  // « Offrir une période » in the agences console: how long the offered plan runs (src/lib/pro/offer.ts).
  founding_offer_months: { group: "publication", type: "int", default: 3, min: 1, max: 12, unit: "months", choices: [1, 2, 3, 6, 12] },
  // How many agences the founding offer is for, and where (« les 10 premières
  // agences de Sfax »); an empty place says « les 10 premières agences ».
  founding_seats: { group: "publication", type: "int", default: 50, min: 1, max: 200, choices: [10, 20, 50, 100] },
  founding_offer_place: { group: "publication", type: "text", default: "", max: 40 },
  // The plan the offer gives (the slug of an offer on sale). With feature_founding_auto, « Ouvrir »
  // gives it by itself to an agence that has no plan, while places last (src/lib/pro/founding.ts).
  founding_offer_plan: { group: "publication", type: "text", default: "pro-pro", max: 40, ltr: true },
  // The plans an agence picks from when it signs up while places last (2026-11-03, the owner:
  // « الوكالة تختار » 40 or 120 annonces): no payment, « Ouvrir » gives the one it picked.
  founding_offer_choices: { group: "publication", type: "list", default: ["pro-pro", "pro-business"], maxItems: 3, maxLen: 40, lower: true },
  // « Envoyer sans payer » under the agence request: the agence comes alone,
  // for the founding offer the console then gives (« Offrir une période »).
  pro_signup_pay_later: { group: "publication", type: "bool", default: true },
  // An agency must give the number of its licence (the Ministry of Commerce's agrément) to ask for its page (0230).
  // Off: the number is asked but may be left out; either way « Agence agréée » shows only once an admin has checked it.
  shop_licence_required: { group: "publication", type: "bool", default: false, href: "/admin/agences" },
  // The guides (0208): how many cards a page of /guides holds, how many
  // « Guides liés » close a guide, how many « Guides utiles » stand beside an
  // annonce and under the catalogue (0 = no strip), and from how many
  // headings a guide gets a table of contents (0 = never).
  guides_per_page: { group: "publication", type: "int", default: 9, min: 3, max: 30, choices: [6, 9, 12, 18, 24] },
  guides_related_count: { group: "publication", type: "int", default: 3, min: 0, max: 6, choices: [0, 2, 3, 4, 6] },
  guides_strip_count: { group: "publication", type: "int", default: 3, min: 0, max: 6, choices: [0, 2, 3, 4] },
  guides_toc_min: { group: "publication", type: "int", default: 3, min: 0, max: 10, choices: [0, 2, 3, 4, 5] },

  // ── Buyers: visits, compare, demandes.
  visits_max_slots: { group: "buyers", type: "int", default: 3, min: 1, max: 5, client: true },
  visits_horizon_days: { group: "buyers", type: "int", default: 30, min: 3, max: 90, unit: "days", client: true },
  // Price offers (0211): on every priced sale (the owner, 2026-11-05; negotiable
  // ones only before), by SMS to the seller only when he said « négociable »,
  // never under this share of the asking price, quick amounts this many percent
  // apart, this many days to answer, and how many offers one buyer makes on one annonce.
  offers_only_negotiable: { group: "buyers", type: "bool", default: false, client: true },
  offers_sms_only_negotiable: { group: "buyers", type: "bool", default: true },
  offers_rent: { group: "buyers", type: "bool", default: false, client: true },
  offers_min_percent: { group: "buyers", type: "int", default: 70, min: 30, max: 95, unit: "percent", choices: [50, 60, 70, 80, 90], client: true },
  offers_chip_step: { group: "buyers", type: "int", default: 5, min: 1, max: 20, unit: "percent", choices: [3, 5, 10], client: true },
  offers_days: { group: "buyers", type: "int", default: 5, min: 1, max: 30, unit: "days", choices: [2, 3, 5, 7, 14] },
  offers_max_per_listing: { group: "buyers", type: "int", default: 2, min: 1, max: 10, choices: [1, 2, 3, 5] },
  compare_max: { group: "buyers", type: "int", default: 3, min: 2, max: 4, client: true },
  requests_max_active: { group: "buyers", type: "int", default: 10, min: 1, max: 50 },
  requests_days: { group: "buyers", type: "int", default: 60, min: 7, max: 365, unit: "days" },
  // Notices a demande gets in one Tunisian day; the next annonces update the last one with
  // a count (0235, 2026-12-05: one person got 125 in a day).
  requests_match_alerts_per_day: { group: "buyers", type: "int", default: 1, min: 1, max: 50, unit: "per_day", choices: [1, 2, 3, 5, 10] },
  // Where « Enregistrer une demande » is offered besides the bottom of the
  // results (the owner, 2026-11-10: the demande was out of sight, fifteen
  // phone screens down the catalogue). A line above the results, a card among
  // them after this many annonces (0 = none), a strip under an annonce and a
  // line under the home search. The annonce's demande starts from its price
  // plus `requests_listing_margin` percent as the budget.
  requests_cta_top: { group: "buyers", type: "bool", default: true },
  requests_cta_card_after: { group: "buyers", type: "int", default: 8, min: 0, max: 24, choices: [0, 4, 8, 12] },
  requests_cta_listing: { group: "buyers", type: "bool", default: true },
  requests_cta_home: { group: "buyers", type: "bool", default: true },
  requests_listing_margin: { group: "buyers", type: "int", default: 10, min: 0, max: 50, unit: "percent", choices: [0, 10, 20, 30] },
  // A visitor fills the demande signed out and confirms the number by SMS at
  // the end, which makes the account (POST /api/requests/guest). Off, or
  // without SMS: login first, as before.
  requests_guest_form: { group: "buyers", type: "bool", default: true },
  // « Ce que les gens cherchent » (/demandes, the owner, 2026-11-15): the open
  // demandes as totals for everyone — where, what kind — so agencies not on Mazed
  // see what the market asks for, plus the home card's count and the Pro page's.
  // Under `requests_board_min` open demandes it keeps quiet. A card per demande
  // only for those saved from `requests_board_cards_since` on (the form promised
  // « Pro agencies only » before): empty = totals only (src/lib/requests/board.ts).
  requests_board: { group: "buyers", type: "bool", default: true },
  requests_board_min: { group: "buyers", type: "int", default: 3, min: 1, max: 50, choices: [1, 3, 5, 10] },
  requests_board_cards_since: { group: "buyers", type: "text", default: "", max: 40, ltr: true },
  // The strip's size, and the smallest plan that earns a place in it: the plan's
  // annonces (10 Starter and up, 40 Pro and up, 120 Business only).
  agency_strip_max: { group: "buyers", type: "int", default: 6, min: 2, max: 12, choices: [4, 6, 8, 12] },
  // The badge's rule: at least `min_rate` percent of the visit requests judged over
  // the last `days` days answered within `hours` hours, and at least
  // `min_requests` of them. The strip puts the reactive agences first.
  reactive_hours: { group: "buyers", type: "int", default: 24, min: 1, max: 168, unit: "hours", choices: [2, 6, 12, 24, 48] },
  reactive_min_rate: { group: "buyers", type: "int", default: 80, min: 50, max: 100, unit: "percent", choices: [60, 70, 80, 90] },
  reactive_min_requests: { group: "buyers", type: "int", default: 3, min: 1, max: 50, choices: [2, 3, 5, 10] },
  reactive_days: { group: "buyers", type: "int", default: 90, min: 7, max: 365, unit: "days", choices: [30, 60, 90, 180] },
  agency_strip_reactive_first: { group: "buyers", type: "bool", default: true },
  // What the credit simulator opens on. The rate is indicative: the bank sets the real one.
  credit_rate_percent: { group: "buyers", type: "number", default: 10, min: 1, max: 30, step: 0.5, unit: "percent" },
  credit_years: { group: "buyers", type: "int", default: 20, min: 5, max: 30, unit: "years", choices: [10, 15, 20, 25] },
  credit_down_percent: { group: "buyers", type: "int", default: 20, min: 0, max: 90, unit: "percent", choices: [10, 20, 30, 40, 50] },
  // Below this price a loan is not what the buyer is asking about: no simulator.
  credit_min_price: { group: "buyers", type: "int", default: 30000, min: 0, max: 5000000, unit: "tnd" },
  agency_strip_min_quota: { group: "buyers", type: "int", default: 40, min: 1, max: 1000, choices: [10, 40, 120] },

  // ── How people reach Mazed Immo.
  contact_whatsapp: { group: "contact", type: "text", default: "+216 58 415 510", max: 30, ltr: true, client: true },
  contact_email: { group: "contact", type: "text", default: "contact@mazed.immo", max: 120, ltr: true },
  contact_phone: { group: "contact", type: "text", default: "", max: 30, ltr: true },
  // The owner's accounts as given on 2026-11-15: TikTok @mazed613 and the big « Mazed »
  // page facebook.com/mazedonline (the old default was the profile id of « Mazed tayara »).
  contact_tiktok: { group: "contact", type: "text", default: "mazed613", max: 60, ltr: true },
  contact_facebook: { group: "contact", type: "text", default: "mazedonline", max: 120, ltr: true },
  // Mazed Immo's Instagram (@mazed_immo, given by the owner on 2026-11-03): a handle or the pasted link.
  contact_instagram: { group: "contact", type: "text", default: "mazed_immo", max: 120, ltr: true },

  // ── Social Publisher (0170) and the listing assistant (0169).
  social_price_tnd: { group: "social", type: "number", default: 0, min: 0, max: 1000, unit: "tnd" },
  social_auto_approve: { group: "social", type: "bool", default: false },
  social_daily_limit: { group: "social", type: "int", default: 10, min: 1, max: 100, unit: "per_day" },
  // The rhythm of each page (2026-11-26, the owner: « one post every 20 minutes, from 8 in the
  // morning to 11 at night »): at least this many minutes between two posts on a page, and only
  // between these hours, Tunis time (src/lib/social/policy.ts nextPostSlot). 0 / 0–24: no rule.
  social_min_gap_minutes: { group: "social", type: "int", default: 20, min: 0, max: 240, unit: "minutes", choices: [0, 10, 15, 20, 30, 60] },
  social_hours_start: { group: "social", type: "int", default: 8, min: 0, max: 23, unit: "hour_of_day", choices: [0, 6, 7, 8, 9, 10] },
  social_hours_end: { group: "social", type: "int", default: 23, min: 1, max: 24, unit: "hour_of_day", choices: [20, 21, 22, 23, 24] },
  // When Meta says « too many » (Instagram's action block, 2026-11-16 → 12-05), the whole
  // account waits this long; blocked again within a day, twice as long, 24 h at most (0234).
  social_pause_minutes: { group: "social", type: "int", default: 180, min: 15, max: 720, unit: "minutes", choices: [60, 120, 180, 360, 720] },
  // Which connected Facebook page is « Mazed » (channel facebook_mazed, 0214): its id
  // (Business Suite's asset_id) or its username. Every other page is Mazed Immo's.
  social_mazed_page: { group: "social", type: "text", default: "1390476427730991", max: 60, ltr: true },
  // The site proposes every annonce that goes online on Mazed's pages (the
  // owner, 2026-11-09), by default the « Mazed » page: an ask waiting in
  // « À valider », nothing posted until an admin approves it.
  social_auto_queue: { group: "social", type: "bool", default: true, href: "/admin/social" },
  social_auto_queue_mazed: { group: "social", type: "bool", default: true },
  social_auto_queue_page: { group: "social", type: "bool", default: false },
  social_auto_queue_instagram: { group: "social", type: "bool", default: false },
  // Annonces that went online in the last days (a year: all of them, the owner wants every one to pass before him).
  social_auto_queue_days: { group: "social", type: "int", default: 365, min: 1, max: 3650, unit: "days", choices: [7, 30, 90, 365] },
  // At most this many asks wait in « À valider » (the tab shows up to 40); no new one while it is full.
  social_auto_queue_waiting_max: { group: "social", type: "int", default: 40, min: 1, max: 40, choices: [10, 20, 40] },
  social_auto_queue_min_photos: { group: "social", type: "int", default: 1, min: 0, max: 10, choices: [0, 1, 2, 3] },
  // TikTok (@mazed613) beside « Mazed » (the owner, 2026-11-15): proposed in the
  // same ask, approved with it. Until the TikTok account is connected, an
  // approved TikTok post waits in « File » as a task, and leaves by itself after.
  social_auto_queue_tiktok: { group: "social", type: "bool", default: true },

  // ── TikTok (src/lib/social/tiktok.ts). An app TikTok has not audited may
  //    only post « only me », to an account set to private; a draft goes to
  //    the TikTok app's inbox, where a person adds the music and posts it.
  // On: each post is sent as a draft to the TikTok app (finished there by hand).
  // Off: posted directly, public or private as the next switch says.
  social_tiktok_draft: { group: "social", type: "bool", default: true },
  // Direct posts: public (once TikTok has approved the app) or « only me ».
  social_tiktok_public: { group: "social", type: "bool", default: false },
  // TikTok's own ceiling is about 15 posts a day, and 5 drafts waiting in the app.
  social_tiktok_daily_limit: { group: "social", type: "int", default: 5, min: 1, max: 15, unit: "per_day", choices: [3, 5, 10, 15] },
  social_tiktok_auto_music: { group: "social", type: "bool", default: true },
  social_tiktok_comments: { group: "social", type: "bool", default: true },
  // The only TikTok account « Connecter TikTok » accepts (no @); empty: whichever signs in.
  social_tiktok_username: { group: "social", type: "text", default: "mazed613", max: 60, ltr: true },
  // TikTok pulls the photos only from a verified domain or URL prefix. For the
  // prefix https://www.mazed.immo/api/social/image/, the signature file TikTok
  // hands over: its name and its text, served at that prefix (api/social/image/[requestId]/route.ts).
  social_tiktok_verify_file: { group: "social", type: "text", default: "", max: 120, ltr: true, pattern: /^[A-Za-z0-9_-]{1,100}\.txt$/ },
  social_tiktok_verify_text: { group: "social", type: "text", default: "", max: 500, ltr: true },

  // ── Prospection (0218): the team that brings private owners to the site.
  //    Off: the screen and its API refuse; the leads and the annonces made stay.
  feature_prospection: { group: "features", type: "bool", default: true, href: "/admin/prospection" },
  // « Vérifier les photos »: the model looks at each photo of an owner's annonce (a phone number, another agency's
  // mark, a face, a screenshot, quality, which room) and the site tells whether the picture is already on another annonce (0220).
  feature_prospect_photo_check: { group: "features", type: "bool", default: true, href: "/admin/prospection" },
  // The daily notice in the bell of each member who has owners to write to again,
  // « oui » waiting for photos, or an SMS that never left (0219).
  prospect_reminders: { group: "features", type: "bool", default: true, href: "/admin/prospection" },
  // The evening notice to the whole-console admins: what each member of the team did that day (0223),
  // and the hour of the evening (Tunis time) from which it goes.
  prospect_report: { group: "features", type: "bool", default: true, href: "/admin/prospection/rapport" },
  prospect_report_hour: { group: "features", type: "int", default: 21, min: 18, max: 23, unit: "hour_of_day", choices: [18, 19, 20, 21, 22, 23], href: "/admin/prospection/rapport" },
  // How long a finished lead keeps the post's text and the poster's name: they are a stranger's words.
  prospect_keep_days: { group: "privacy", type: "int", default: 180, min: 30, max: 1825, unit: "days", choices: [90, 180, 365], href: "/admin/prospection" },
  // How many owners one member may write to in a day: the number the team
  // writes from is a private one, and a platform that sees a burst may block it.
  prospect_daily_cap: { group: "limits", type: "int", default: 30, min: 1, max: 500, unit: "per_day", choices: [10, 20, 30, 50, 100], href: "/admin/prospection" },
  // The smallest area the team may record (2026-12-05): « 1 » typed for « I don't know » put « 1 m² » on 1 959 annonces.
  // A smaller number is saved as no area at all, and the annonce shows none.
  prospect_area_min: { group: "limits", type: "int", default: 10, min: 1, max: 100, unit: "sqm", choices: [5, 10, 20, 30], client: true, href: "/admin/prospection" },
  // A price the team types under this is no price: the annonce says « السوم عند الطلب » (39 said « 1 DT », 2026-12-05).
  prospect_price_min: { group: "limits", type: "int", default: 50, min: 1, max: 10000, unit: "tnd", choices: [10, 50, 100, 500], client: true, href: "/admin/prospection" },
  // « المساحة عند الطلب » (2026-12-07, the owner): the team marks a post that gives no area, and the annonce goes online
  // without one — the category's required area is waived for the team's annonces only. Off: the area must be typed.
  prospect_area_on_request: { group: "limits", type: "bool", default: true, client: true, href: "/admin/prospection" },
  // The team of Mazed Immo publishes past an owner's free places (2026-11-16): its members are staff with an admin
  // account, not sellers. Off: only the whole-console admin does, a member is held to the owner's places (402).
  // The moderation is unchanged either way: an annonce still waits for an admin when auto-publication is off.
  prospect_team_unlimited: { group: "limits", type: "bool", default: true, href: "/admin/prospection" },
  // « Confirmé par l'équipe Mazed » on an annonce the team confirmed with its owner.
  prospect_show_badge: { group: "publication", type: "bool", default: true, client: true, href: "/admin/prospection" },
  // The number an owner can call about their annonce (the SMS carries it); the WhatsApp contact when empty.
  prospect_team_phone: { group: "contact", type: "text", default: "", max: 30, ltr: true, href: "/admin/prospection" },
  // The messages (src/lib/prospection/templates.ts lists the {holes}).
  prospect_ask_ar: { group: "publication", type: "text", default: ASK_AR, max: 800, multiline: true, href: "/admin/prospection" },
  prospect_ask_fr: { group: "publication", type: "text", default: ASK_FR, max: 800, multiline: true, href: "/admin/prospection" },
  prospect_ask_agency_ar: { group: "publication", type: "text", default: ASK_AGENCY_AR, max: 900, multiline: true, href: "/admin/prospection" },
  prospect_ask_agency_fr: { group: "publication", type: "text", default: ASK_AGENCY_FR, max: 900, multiline: true, href: "/admin/prospection" },
  prospect_confirm_ar: { group: "publication", type: "text", default: CONFIRM_AR, max: 900, multiline: true, href: "/admin/prospection" },
  prospect_confirm_fr: { group: "publication", type: "text", default: CONFIRM_FR, max: 900, multiline: true, href: "/admin/prospection" },
  prospect_sms_ar: { group: "publication", type: "text", default: SMS_AR, max: 400, multiline: true, href: "/admin/prospection" },
  prospect_sms_fr: { group: "publication", type: "text", default: SMS_FR, max: 400, multiline: true, href: "/admin/prospection" },
  ai_daily_budget_usd: { group: "social", type: "number", default: 2, min: 0, max: 100, step: 0.5 },
  // Prospection reads the pasted posts with Haiku instead of Opus (src/lib/prospection/server.ts,
  // 2026-11-26): about 40 times cheaper, so the team's daily share covers the whole day.
  ai_prospect_fast_model: { group: "social", type: "bool", default: true },
  // « Vérifier les photos » with Haiku too (src/lib/prospection/photoCheck.server.ts, 2026-11-26):
  // on Opus each check cost about 2.4 cents, and twenty of them used a member's whole daily share.
  ai_photo_check_fast_model: { group: "social", type: "bool", default: true },
  // One account's share of it: at about 4 cents a call, half a dollar is a dozen conversations.
  ai_user_daily_budget_usd: { group: "social", type: "number", default: 0.5, min: 0, max: 100, step: 0.1 },

  // ── Where sellers pay (manual transfer / D17). Secret: the checkout reads
  //    them on the server, for a payer with an open payment only.
  payee_name: { group: "payment", type: "text", default: "", max: 200, secret: true },
  payee_bank: { group: "payment", type: "text", default: "", max: 200, secret: true },
  payee_rib: { group: "payment", type: "text", default: "", max: 40, ltr: true, secret: true },
  payee_iban: { group: "payment", type: "text", default: "", max: 40, ltr: true, secret: true },
  payee_d17: { group: "payment", type: "text", default: "", max: 40, ltr: true, secret: true },

  // ── On every invoice (0175): copied into each one when it is issued.
  company_name: { group: "company", type: "text", default: "", max: 200 },
  company_tax_id: { group: "company", type: "text", default: "", max: 40, ltr: true },
  company_address: { group: "company", type: "text", default: "", max: 200, multiline: true },
  invoice_vat_rate: { group: "company", type: "number", default: null, min: 0, max: 50, unit: "percent", optional: true },

  // ── Abuse limits: how often one person may do a thing.
  limit_visits_per_day: { group: "limits", type: "int", default: 10, min: 1, max: 200, unit: "per_day" },
  // Meta's AI crawler, let in through a small door (src/lib/crawlers.ts): pages a day, 0 = closed.
  crawler_meta_daily_budget: { group: "limits", type: "int", default: 3000, min: 0, max: 50000, unit: "per_day", choices: [0, 1000, 3000, 10000, 50000] },
  limit_offers_per_day: { group: "limits", type: "int", default: 10, min: 1, max: 200, unit: "per_day" },
  limit_price_questions_per_day: { group: "limits", type: "int", default: 10, min: 1, max: 200, unit: "per_day" },
  limit_drafts_per_account: { group: "limits", type: "int", default: 30, min: 1, max: 500 },
  limit_reports_per_hour: { group: "limits", type: "int", default: 10, min: 1, max: 200, unit: "per_hour" },
  limit_edits_per_hour: { group: "limits", type: "int", default: 20, min: 1, max: 200, unit: "per_hour" },
  limit_phone_reveals_per_hour: { group: "limits", type: "int", default: 40, min: 1, max: 1000, unit: "per_hour" },
  limit_suggestions_per_day: { group: "limits", type: "int", default: 30, min: 1, max: 500, unit: "per_day" },
  limit_shop_create_per_hour: { group: "limits", type: "int", default: 5, min: 1, max: 50, unit: "per_hour" },
  // Adding to an agence's team says whether a phone number has an account (the members route).
  limit_member_adds_per_hour: { group: "limits", type: "int", default: 20, min: 1, max: 200, unit: "per_hour" },
  sms_daily_cap: { group: "limits", type: "int", default: 6, min: 0, max: 50, unit: "per_day" },
  // The console's bell (0235, 2026-12-05): a notice that repeats — same kind, same title — while
  // unread updates the one already there with a count, for this many hours. 0: one notice per event.
  admin_notice_group_hours: { group: "limits", type: "int", default: 24, min: 0, max: 168, unit: "hours", choices: [0, 6, 12, 24, 48] },
  // The verification codes (/api/auth/phone/send): every one costs an SMS. The
  // ceiling for the whole site in a day — a script rotating numbers and addresses
  // stops here — and the countries a code may be sent to (the forms' dial codes).
  otp_daily_cap: { group: "limits", type: "int", default: 1000, min: 10, max: 100000, unit: "per_day" },
  otp_dial_codes: {
    group: "limits",
    type: "list",
    default: ["+216", "+33", "+39", "+49", "+32", "+41", "+34", "+31", "+44", "+1", "+971", "+966", "+974", "+965", "+973", "+968", "+961", "+962", "+20", "+212", "+213", "+90"],
    maxItems: 40,
    maxLen: 5,
  },
  // One alert per error per this many hours (0185 reads it with the same default).
  error_alert_hours: { group: "limits", type: "int", default: 6, min: 1, max: 24, unit: "hours", choices: [1, 6, 24] },

  // ── Personal data (0182): the version of the CGU and privacy policy people
  //    accept, and how long the nightly jobs keep each trace. The SQL jobs
  //    read these keys with the same defaults; 0 keeps that trace. Payments,
  //    invoices and the admin audit trail are never deleted by them.
  legal_version: { group: "privacy", type: "text", default: "2026-10", max: 40, ltr: true },
  privacy_anonymize_days: { group: "privacy", type: "int", default: 30, min: 1, max: 90, unit: "days", choices: [7, 14, 30, 60, 90] },
  privacy_page_views_days: { group: "privacy", type: "int", default: 90, min: 0, max: 730, unit: "days", choices: [30, 60, 90, 180, 365, 0] },
  privacy_activity_days: { group: "privacy", type: "int", default: 365, min: 0, max: 730, unit: "days", choices: [90, 180, 365, 730, 0] },
  privacy_notifications_days: { group: "privacy", type: "int", default: 30, min: 0, max: 365, unit: "days", choices: [7, 14, 30, 60, 90, 180, 0] },
  // The console's second step for every admin (src/lib/admin/mfa.ts, 2026-12-05). Off: only the
  // admins who set up the authenticator app type its code. On: the others set it up at their next visit.
  admin_mfa_required: { group: "privacy", type: "bool", default: false, href: "/admin/equipe" },
  privacy_traces_days: { group: "privacy", type: "int", default: 365, min: 0, max: 730, unit: "days", choices: [90, 180, 365, 730, 0] },
  // The scheduled jobs' run log (0188): technical, no personal data, and it
  // grew to half the database. Always pruned — no 0 here.
  cron_history_days: { group: "privacy", type: "int", default: 7, min: 1, max: 90, unit: "days", choices: [3, 7, 14, 30, 90] },
  // Uploads no row names (0197): the photos of a wizard never sent, the
  // receipts of a payment never made. Swept nightly once older than this; the
  // delay keeps an upload still in flight out of the sweep.
  uploads_prune_days: { group: "privacy", type: "int", default: 2, min: 1, max: 30, unit: "days", choices: [1, 2, 3, 7, 14, 30] },

  // ── Google Analytics 4 (src/components/analytics/GoogleAnalytics.tsx), on
  //    top of the site's own page-view log. Nothing from Google loads while
  //    the switch is off or the ID empty, nor on the console.
  analytics_ga_enabled: { group: "analytics", type: "bool", default: true, client: true },
  // The property's measurement ID, as GA4 shows it: « G-XXXXXXXXXX ».
  analytics_ga_id: { group: "analytics", type: "text", default: "", max: 20, ltr: true, upper: true, pattern: GA_ID_PATTERN, client: true },
  // Proof that the site is the owner's, for Google Search Console and Bing Webmaster
  // Tools (2026-11-25): the code each one gives for the « balise HTML » method, written
  // into every page's <head>. Empty: no tag.
  seo_google_verification: { group: "analytics", type: "text", default: "", max: 100, ltr: true, pattern: /^[A-Za-z0-9_-]{10,100}$/ },
  seo_bing_verification: { group: "analytics", type: "text", default: "", max: 100, ltr: true, pattern: /^[A-Za-z0-9_-]{10,100}$/ },
  // IndexNow (src/lib/indexnow.ts): the annonces changed each hour are sent to Bing and the
  // engines that share its feed; the key is published at /indexnow.txt (public by design).
  seo_indexnow_enabled: { group: "analytics", type: "bool", default: true },
  seo_indexnow_key: { group: "analytics", type: "text", default: "4c881cab12039e664829d0e93c53ec9f", max: 128, ltr: true, pattern: /^[A-Za-z0-9-]{8,128}$/ },
  // On: Google loads only once the visitor said yes to the bar (and never
  // after a no). Off: it loads for everyone, with advertising signals denied.
  analytics_ask_consent: { group: "analytics", type: "bool", default: true, client: true },

  // ── The site's own count (0204 site_events, src/lib/analytics/events.ts):
  //    every search, annonce opened, number shown, step of the publish form…
  //    kept in the database, exact and per annonce, beside Google's sampled
  //    and consent-gated figures. No name, number, e-mail or address.
  analytics_events_enabled: { group: "analytics", type: "bool", default: true, client: true },
  // On: the site's own count waits for the visitor's yes too (when asked):
  // nothing leaves the browser before « Accepter ». Off (since 2026-12-05,
  // when « On » was found to see about one visitor in six): it counts
  // everyone, pseudonymously, with a key that changes every day and no cookie.
  analytics_events_consent: { group: "analytics", type: "bool", default: false, client: true },
  // The cookie-free count (the switch above off) goes on after « Refuser »,
  // which turns Google off and drops the browser's id. Off: a no stops it too.
  analytics_count_refusals: { group: "analytics", type: "bool", default: true, client: true },
  // The team's devices (marked when an admin opens the console in them) and
  // signed-in admins are not counted, by Google nor by the site.
  analytics_exclude_team: { group: "analytics", type: "bool", default: true, client: true },
  // The first page of a visit keeps where it came from: the referrer's host,
  // the link's utm_* words, Facebook / Instagram's own browser (« Sources »).
  analytics_capture_sources: { group: "analytics", type: "bool", default: true, client: true },
  // How long an event is kept before the nightly job deletes it. 180 since 2026-12-05 (the owner's
  // choice): counting every visitor makes about ten times the rows. The SQL job's own fallback is
  // still 365, so the live app_settings row says 180.
  analytics_events_days: { group: "analytics", type: "int", default: 180, min: 30, max: 730, unit: "days", choices: [90, 180, 365, 730] },
  // What one browser may send in an hour: a reader opens a few dozen annonces in an evening.
  analytics_events_per_hour: { group: "analytics", type: "int", default: 600, min: 100, max: 5000, unit: "per_hour", choices: [200, 600, 1200, 3000] },
  // The GA4 property the console reads reports from (Administration → Paramètres
  // de la propriété → « ID de la propriété », a number). The service account's
  // key is the GA4_SERVICE_ACCOUNT_JSON environment variable, never a setting.
  analytics_ga_property_id: { group: "analytics", type: "text", default: "", max: 20, ltr: true, pattern: /^[0-9]{5,15}$/ },
  // A report fetched from Google is reused for this long before it is asked again.
  analytics_ga_cache_minutes: { group: "analytics", type: "int", default: 60, min: 5, max: 1440, unit: "minutes", choices: [15, 30, 60, 180, 360, 1440] },
  // ── The page's rules (/admin/analytics).
  // How many rows each ranking shows (annonces, agences, searches, governorates).
  analytics_top_limit: { group: "analytics", type: "int", default: 10, min: 5, max: 100, choices: [5, 10, 20, 50] },
  // An annonce « expiring soon » ends within this many days.
  analytics_expiring_days: { group: "analytics", type: "int", default: 7, min: 1, max: 60, unit: "days", choices: [3, 7, 14, 30] },
  // Insights: how many sentences « À retenir » shows at most.
  analytics_insights_limit: { group: "analytics", type: "int", default: 8, min: 3, max: 20, choices: [5, 8, 12] },
  // Insights: the weeks before the latest one a figure is compared with.
  analytics_baseline_weeks: { group: "analytics", type: "int", default: 8, min: 4, max: 26, choices: [4, 8, 12] },
  // Insights: a figure this many standard deviations from its baseline average is an anomaly.
  analytics_anomaly_sigma: { group: "analytics", type: "number", default: 2, min: 1, max: 4, step: 0.5, choices: [1.5, 2, 2.5, 3] },
  // Insights: a figure that moved by at least this much week over week is a mover…
  analytics_mover_min_percent: { group: "analytics", type: "int", default: 20, min: 5, max: 100, unit: "percent", choices: [10, 20, 30, 50] },
  // …as long as one of the two weeks reached this many (two to three is no news).
  analytics_mover_min_count: { group: "analytics", type: "int", default: 5, min: 1, max: 1000, choices: [5, 10, 20] },
  // Insights: a search with no result repeated this many times deserves a look.
  analytics_zero_search_min: { group: "analytics", type: "int", default: 3, min: 1, max: 100, choices: [2, 3, 5, 10] },
  // Insights: an annonce seen this many times without one contact is flagged.
  analytics_no_contact_min_views: { group: "analytics", type: "int", default: 30, min: 5, max: 1000, choices: [10, 20, 30, 50, 100] },
  // Insights: a governorate searched at least this often…
  analytics_gov_demand_min: { group: "analytics", type: "int", default: 20, min: 5, max: 1000, choices: [10, 20, 50, 100] },
  // …with fewer annonces online than this lacks supply.
  analytics_gov_low_supply: { group: "analytics", type: "int", default: 5, min: 1, max: 100, choices: [3, 5, 10, 20] },
  // ── « Le marché en chiffres » (/marche, src/lib/market/stats.ts).
  // A median or a demand figure is shown only when at least this many
  // annonces (or searches, visits, demandes) are behind it — 0207 applies the
  // rule in SQL; under it the page says there is not enough data yet.
  public_stats_min_sample: { group: "analytics", type: "int", default: 5, min: 2, max: 100, choices: [3, 5, 10, 20] },
  // The page's figures are computed again at most this often (kept in analytics_cache).
  public_stats_cache_minutes: { group: "analytics", type: "int", default: 60, min: 5, max: 1440, unit: "minutes", choices: [15, 30, 60, 180, 360, 1440] },

  // ── Paid services (0203, /admin/abonnements): an SMS before Vercel,
  //    Supabase, a domain or a credit runs out. The watchdog in the database
  //    (services_watchdog) reads the same keys with the same defaults.
  services_alerts_enabled: { group: "services", type: "bool", default: true, href: "/admin/abonnements" },
  // Who gets them: the owner's number by default (« lassad », 2026-11-01).
  services_sms_recipients: { group: "services", type: "list", default: ["+216 98 124 111"], maxItems: 5, maxLen: 20 },
  // The first SMS, this many days before the end; each service may say otherwise.
  services_lead_days: { group: "services", type: "int", default: 4, min: 1, max: 30, unit: "days", choices: [1, 3, 4, 7, 14] },
  services_alert_day_before: { group: "services", type: "bool", default: true },
  services_alert_on_day: { group: "services", type: "bool", default: true },
  // No reminder between these hours (Tunis time); it goes when they end.
  services_quiet_start: { group: "services", type: "int", default: 22, min: 0, max: 23, unit: "hour_of_day", choices: [20, 21, 22, 23] },
  services_quiet_end: { group: "services", type: "int", default: 8, min: 0, max: 23, unit: "hour_of_day", choices: [6, 7, 8, 9, 10] },
  // A blocked or unreachable site is sent even at night.
  services_urgent_at_night: { group: "services", type: "bool", default: true },
  services_sms_arabic: { group: "services", type: "bool", default: true },
  // Below this many SMS left on WinSMS, one SMS says to top up. 0 = never.
  services_sms_low_balance: { group: "services", type: "int", default: 200, min: 0, max: 5000, unit: "sms", choices: [100, 200, 500, 1000, 0] },
} as const satisfies Record<string, SettingDef>;

export type SettingKey = keyof typeof SETTINGS;
export type Settings = { [K in SettingKey]: ValueOf<(typeof SETTINGS)[K]> };
export type ClientSettingKey = {
  [K in SettingKey]: (typeof SETTINGS)[K] extends { client: true } ? K : never;
}[SettingKey];
export type ClientSettings = Pick<Settings, ClientSettingKey>;

/** The console's tabs, in order. */
export const SETTING_GROUPS = [
  "features", "home", "moderation", "publication", "buyers", "contact", "social", "payment", "company", "limits", "privacy", "analytics", "services",
] as const;

export function isSettingKey(k: string): k is SettingKey {
  return Object.prototype.hasOwnProperty.call(SETTINGS, k);
}
