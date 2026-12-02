import { getLocale, getTranslations } from "next-intl/server";
import { Phone, Search, ExternalLink, PhoneOff } from "lucide-react";
import { requireAdmin } from "@/lib/admin/session";
import { getServiceSupabase } from "@/lib/supabase/admin";
import { Link } from "@/i18n/navigation";
import { AdminPage, PageHeader, EmptyState, StatusPill } from "@/components/admin/kit";
import { Ltr } from "@/components/ui/Ltr";
import { formatDate, formatNumber, formatTND } from "@/lib/utils";
import { governorateLabel } from "@/lib/tunisia";
import { searchHref } from "@/lib/admin/search";
import { PHONE_MIN_DIGITS, formatTnPhone, groupByStatus, phoneKey } from "@/lib/admin/phoneCard";
import { loadPhoneCard } from "@/lib/admin/phoneCard.server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function generateMetadata() {
  const t = await getTranslations("adminPhone");
  return { title: t("title") };
}

/**
 * « Par téléphone » (2026-12-02, the owner: « a search by phone number: anyone
 * who calls us, by their number we see who they are and what they have — every
 * annonce — and take one down when it is sold »). One number, one card: the
 * accounts, the agence, every annonce in any status (each opens its panel,
 * where « Vendu », « Archiver »… are), the Prospection leads. Any member opens
 * the page; each part shows to those who may open its section (phoneCard.server);
 * the Prospection team sees the annonces too, without the panel's actions.
 */
export default async function AdminPhonePage({ searchParams }: { searchParams: Promise<{ n?: string }> }) {
  const { user, scopes } = await requireAdmin();
  const sp = await searchParams;
  const locale = await getLocale();
  const t = await getTranslations("adminPhone");
  const tAdmin = await getTranslations("admin");
  const tLead = await getTranslations("adminProspection.col");
  const admin = getServiceSupabase();
  if (!admin) return <p className="text-[13px] text-muted">{tAdmin("serviceNotConfigured")}</p>;

  const typed = (sp.n ?? "").slice(0, 40);
  const key = phoneKey(typed);
  const card = key ? await loadPhoneCard(admin, key, { scopes, userId: user.id }) : null;
  const nothing =
    card && card.accounts.length === 0 && card.shops.length === 0 && (card.listings?.length ?? 0) === 0 && (card.leads?.length ?? 0) === 0;
  const groups = card?.listings ? groupByStatus(card.listings) : [];
  const date = (iso: string | null) => (iso ? formatDate(iso, locale, "medium") : "—");

  return (
    <AdminPage>
      <PageHeader title={t("title")} description={t("description")} />

      <form method="get" className="mt-5 flex max-w-xl gap-2" role="search">
        <label htmlFor="phone-n" className="sr-only">{t("label")}</label>
        <div className="relative flex-1">
          <Phone className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            id="phone-n"
            name="n"
            type="tel"
            inputMode="tel"
            autoComplete="off"
            autoFocus
            defaultValue={typed}
            placeholder={t("placeholder")}
            dir="ltr"
            className="h-11 w-full rounded-xl border border-border bg-surface ps-9 pe-3 text-[15px] font-semibold text-foreground"
          />
        </div>
        <button type="submit" className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-foreground px-4 text-[13px] font-bold text-[var(--background)]">
          <Search className="size-4" aria-hidden /> {t("search")}
        </button>
      </form>

      {typed && !key && <p className="mt-3 text-[13px] text-[var(--tone-warn)]">{t("tooShort", { min: PHONE_MIN_DIGITS })}</p>}

      {card && nothing && (
        <div className="mt-6">
          <EmptyState Icon={PhoneOff} tone="filtered" title={t("nothingTitle", { phone: formatTnPhone(typed) })} hint={t("nothingHint")} />
        </div>
      )}

      {card && !nothing && (
        <div className="mt-6 grid gap-6">
          {card.doNotContact && (
            <p className="rounded-xl border border-[var(--tone-bad)]/30 bg-[var(--tone-bad-bg)] px-4 py-3 text-[13px] font-semibold text-[var(--tone-bad)]">
              {t("doNotContact")}
            </p>
          )}

          {/* Who: the accounts and their agence. */}
          <section aria-labelledby="phone-who" className="grid gap-2">
            <h2 id="phone-who" className="text-[15px] font-extrabold text-foreground">{t("who")}</h2>
            {card.accounts.length === 0 && card.shops.length === 0 && <p className="text-[13px] text-muted">{t("noAccount")}</p>}
            {card.accounts.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[14px] font-bold text-foreground">{a.full_name?.trim() || t("noName")}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-muted">
                    <Ltr>{formatTnPhone(a.phone)}</Ltr>
                    <StatusPill status={a.role} />
                    <span>{t("since", { date: date(a.created_at) })}</span>
                    {a.banned_at && <span className="font-semibold text-[var(--tone-bad)]">{t("banned")}</span>}
                    {a.deleted_at && <span className="font-semibold text-[var(--tone-bad)]">{t("deleted")}</span>}
                  </p>
                </div>
                <Link href={searchHref.seller(a.id, a.phone) as "/admin/vendeurs"} className="text-[12.5px] font-bold text-foreground underline-offset-2 hover:underline">
                  {t("openAccount")}
                </Link>
              </div>
            ))}
            {card.shops.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[14px] font-bold text-foreground">{s.name}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[12.5px] text-muted">
                    <span>{t("agency")}</span>
                    {s.phone && <Ltr>{formatTnPhone(s.phone)}</Ltr>}
                    {s.governorate && <span>{governorateLabel(s.governorate, locale)}</span>}
                    <StatusPill status={s.status} />
                  </p>
                </div>
                <Link href={searchHref.shop(s.id) as "/admin/agences"} className="text-[12.5px] font-bold text-foreground underline-offset-2 hover:underline">
                  {t("openAgency")}
                </Link>
              </div>
            ))}
          </section>

          {/* What they have: every annonce, by status. */}
          {card.listings && (
            <section aria-labelledby="phone-listings" className="grid gap-3">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 id="phone-listings" className="text-[15px] font-extrabold text-foreground">
                  {t("listings", { count: card.listings.length })}
                </h2>
                <p className="text-[12.5px] text-muted">
                  {groups.map((g) => `${tAdmin.has(`status.${g.status}`) ? tAdmin(`status.${g.status}`) : g.status} ${g.rows.length}`).join(" · ")}
                </p>
              </div>
              {card.listings.length === 0 ? (
                <p className="text-[13px] text-muted">{t("noListings")}</p>
              ) : (
                <>
                  <p className="text-[12.5px] text-muted">{t(card.canActOnListings ? "listingsHint" : "listingsHintTeam")}</p>
                  {groups.map((g) => (
                    <div key={g.status} className="overflow-hidden rounded-xl border border-border bg-surface">
                      <div className="flex items-center gap-2 border-b border-border bg-surface-2 px-4 py-2">
                        <StatusPill status={g.status} />
                        <span className="mazed-tabular text-[12px] font-bold text-muted">{g.rows.length}</span>
                      </div>
                      <ul className="divide-y divide-border">
                        {g.rows.map((l) => (
                          <li key={l.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[13.5px] font-bold text-foreground">{l.title}</p>
                              <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted">
                                {l.reference && <Ltr className="font-semibold">{l.reference}</Ltr>}
                                <span>
                                  {l.price_on_request || l.price == null ? t("priceOnRequest") : formatTND(Number(l.price), locale)}
                                  {l.deal_type === "rent" ? ` ${t("perMonth")}` : ""}
                                </span>
                                {l.governorate && <span>{governorateLabel(l.governorate, locale)}</span>}
                                <span>{t(l.published_at ? "publishedOn" : "createdOn", { date: date(l.published_at ?? l.created_at) })}</span>
                                <span>{t("views", { count: formatNumber(l.view_count ?? 0, locale) })}</span>
                              </p>
                            </div>
                            <div className="flex items-center gap-3">
                              {l.status === "published" && (
                                <a
                                  href={`/${locale}/annonces/${l.id}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-muted hover:text-foreground"
                                >
                                  <ExternalLink className="size-3.5" aria-hidden /> {t("onSite")}
                                </a>
                              )}
                              {card.canActOnListings && (
                                <Link
                                  href={searchHref.listing(l.id, l.reference) as "/admin/annonces"}
                                  className="rounded-lg bg-foreground px-3 py-1.5 text-[12.5px] font-bold text-[var(--background)]"
                                >
                                  {t("openListing")}
                                </Link>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </>
              )}
            </section>
          )}

          {/* How the team came to them. */}
          {card.leads && card.leads.length > 0 && (
            <section aria-labelledby="phone-leads" className="grid gap-2">
              <h2 id="phone-leads" className="text-[15px] font-extrabold text-foreground">{t("leads", { count: card.leads.length })}</h2>
              <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
                {card.leads.map((ld) => (
                  <li key={ld.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-[12.5px]">
                    <span className="flex flex-wrap items-center gap-x-3 text-muted">
                      <span className="font-semibold text-foreground">{ld.poster_name || t("noName")}</span>
                      <span>{tLead.has(ld.status) ? tLead(ld.status) : ld.status}</span>
                      <span>{date(ld.created_at)}</span>
                      {ld.member && <span>{t("byMember", { name: ld.member })}</span>}
                    </span>
                    {ld.canOpen && (
                      <Link href={`/admin/prospection/${ld.id}` as "/admin/prospection"} className="font-bold text-foreground underline-offset-2 hover:underline">
                        {t("openLead")}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </AdminPage>
  );
}
