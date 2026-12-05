import type { SupabaseClient } from "@supabase/supabase-js";
import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { daysOf, periodQuery, type Period } from "@/lib/analytics/period";
import * as q from "@/lib/analytics/queries";
import { BarList, StackedBars } from "@/components/charts/Charts";
import type { Formatters } from "../format";
import { Card, Empty, ErrorNote, errorText, Grid, Section, Table, type TableRow } from "../ui";

/** The day series shows the leading channels, the rest folded into one (a shade per stack, four at most). */
const STACKS = 3;

/** A channel's name as the page says it; an unknown one as stored. */
function namer(t: { has: (k: string) => boolean; (k: never): string }) {
  return (src: string): string => (t.has(`sources.channels.${src}`) ? t(`sources.channels.${src}` as never) : src);
}

function share(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 1000) / 10 : 0;
}

/**
 * « D'où viennent les visiteurs » (0236): the site's own count, every visitor
 * of the period by the channel of their first landing — with how many opened
 * an annonce and how many contacted — the tagged campaigns, the sites that
 * sent them and the pages they arrived on. On the « Trafic » tab, above
 * Google's report.
 */
export async function SourcesSection({ admin, period, limit, f }: { admin: SupabaseClient; period: Period; limit: number; f: Formatters }) {
  const t = await getTranslations("adminAnalytics");
  const channelName = namer(t);
  let s: q.Sources;
  try {
    s = await q.sources(admin, period, limit);
  } catch (e) {
    return <ErrorNote text={t("error", { message: errorText(e) })} />;
  }
  const unknown = Math.max(0, s.visitors - s.with_source);
  const row = (key: string, cells: Record<string, React.ReactNode>, csv: (string | number)[]): TableRow => ({ _key: key, _csv: csv, ...cells });

  // The day series: the leading channels of the period, the rest as one.
  const days = daysOf(period);
  const lead = s.channels.slice(0, STACKS).map((c) => c.src);
  const perDay = (match: (src: string) => boolean) =>
    days.map((d) => s.daily.filter((x) => x.day === d && match(x.src)).reduce((a, x) => a + x.visitors, 0));
  const stacks = lead.map((src) => ({ name: channelName(src), values: perDay((x) => x === src) }));
  if (s.channels.length > STACKS) stacks.push({ name: t("sources.others"), values: perDay((x) => !lead.includes(x)) });

  return (
    <Section title={t("sources.title")} hint={t("sources.hint")}>
      {s.with_source === 0 ? (
        <Empty text={t("sources.empty")} />
      ) : (
        <>
          <Grid>
            <Card>
              <p className="text-[12px] font-semibold text-muted">{t("sources.byChannel", { count: f.n(s.with_source) })}</p>
              <div className="mt-3">
                <BarList
                  format={f.n}
                  items={s.channels.map((c) => ({
                    label: channelName(c.src),
                    value: c.visitors,
                    sub: [
                      t("sources.share", { pct: f.pct(share(c.visitors, s.with_source)) }),
                      t("sources.viewed", { pct: f.pct(share(c.viewed, c.visitors)) }),
                      t("sources.contacted", { pct: f.pct(share(c.contacted, c.visitors)) }),
                      c.paid > 0 ? t("sources.paid", { count: f.n(c.paid) }) : null,
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  }))}
                />
              </div>
              {unknown > 0 && <p className="mt-3 text-[11.5px] text-subtle">{t("sources.unknown", { count: f.n(unknown) })}</p>}
            </Card>
            {days.length > 1 && (
              <Card>
                <p className="text-[12px] font-semibold text-muted">{t("sources.daily")}</p>
                <div className="mt-2">
                  <StackedBars label={t("sources.daily")} labels={days.map(f.day)} stacks={stacks} format={f.n} />
                </div>
              </Card>
            )}
          </Grid>
          <Grid>
            <Section
              title={t("sources.campaigns")}
              hint={t.rich("sources.campaignsHint", {
                // The link's words read left to right in Arabic too, and wrap on a phone.
                code: (chunks) => <code dir="ltr" className="rounded bg-surface-2 px-1 font-mono text-[11px] [overflow-wrap:anywhere]">{chunks}</code>,
              })}
            >
              <Table name={t("sources.campaigns")} exportLabel={t("common.export")} empty={t("sources.noCampaign")}
                columns={[
                  { key: "source", label: "utm_source" },
                  { key: "medium", label: "utm_medium", hideBelow: "sm" },
                  { key: "campaign", label: "utm_campaign" },
                  { key: "visitors", label: t("sources.cols.visitors"), num: true },
                  { key: "contacted", label: t("sources.cols.contacted"), num: true },
                ]}
                rows={s.campaigns.map((c, i) =>
                  row(`${i}`, {
                    source: <span dir="ltr">{c.source ?? "—"}</span>,
                    medium: <span dir="ltr">{c.medium ?? "—"}</span>,
                    campaign: <span dir="ltr">{c.campaign ?? "—"}</span>,
                    visitors: f.n(c.visitors),
                    contacted: f.n(c.contacted),
                  }, [c.source ?? "", c.medium ?? "", c.campaign ?? "", c.visitors, c.contacted]),
                )} />
            </Section>
            <Section title={t("sources.referrers")}>
              <Table name={t("sources.referrers")} exportLabel={t("common.export")} empty={t("common.empty")}
                columns={[
                  { key: "host", label: t("sources.cols.site") },
                  { key: "channel", label: t("sources.cols.channel") },
                  { key: "visitors", label: t("sources.cols.visitors"), num: true },
                ]}
                rows={s.referrers.map((r, i) =>
                  row(`${i}`, { host: <span dir="ltr" className="whitespace-nowrap">{r.host}</span>, channel: channelName(r.src), visitors: f.n(r.visitors) }, [r.host, r.src, r.visitors]),
                )} />
            </Section>
            <Section title={t("sources.landingPages")}>
              <Table name={t("sources.landingPages")} exportLabel={t("common.export")} empty={t("common.empty")}
                columns={[
                  { key: "page", label: t("sources.cols.page") },
                  { key: "visitors", label: t("sources.cols.visitors"), num: true },
                ]}
                rows={s.landing_pages.map((p, i) => row(`${i}`, { page: <span dir="ltr" className="break-all">{p.path}</span>, visitors: f.n(p.visitors) }, [p.path, p.visitors]))} />
            </Section>
          </Grid>
        </>
      )}
    </Section>
  );
}

/** The Overview's short version: the leading channels and a link to the whole of it. */
export async function SourcesSummary({ sources, period, f }: { sources: q.Sources; period: Period; f: Formatters }) {
  const t = await getTranslations("adminAnalytics");
  const channelName = namer(t);
  const top = sources.channels.slice(0, 5);
  return (
    <Section
      title={t("sources.title")}
      hint={t("sources.hint")}
      action={
        <Link href={`/admin/analytics${periodQuery(period, { tab: "traffic" })}` as never} className="inline-flex items-center gap-1 text-[12px] font-semibold text-foreground hover:underline">
          {t("sources.more")}
          <ArrowRight className="size-3.5 rtl:-scale-x-100" strokeWidth={2} aria-hidden />
        </Link>
      }
    >
      {top.length === 0 ? (
        <Empty text={t("sources.empty")} />
      ) : (
        <Card>
          <BarList
            format={f.n}
            items={top.map((c) => ({
              label: channelName(c.src),
              value: c.visitors,
              sub: `${t("sources.share", { pct: f.pct(share(c.visitors, sources.with_source)) })} · ${t("sources.contacted", { pct: f.pct(share(c.contacted, c.visitors)) })}`,
            }))}
          />
        </Card>
      )}
    </Section>
  );
}
