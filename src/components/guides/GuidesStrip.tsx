import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getSettings } from "@/lib/settings/server";
import { publishedGuides } from "@/lib/guides/server";
import { guidesForListing } from "@/lib/guides/articles";
import type { DealType } from "@/lib/listings/deal";
import { GuideCard } from "./GuideCard";
import { ArrowRight } from "lucide-react";

/**
 * « Guides utiles » — a few guides beside an annonce, under the catalogue and
 * near the end of the home page (there, with nothing to go by, the newest),
 * picked by what the reader is doing (buying, renting) and what they are
 * looking at (a flat, a plot): src/lib/guides/articles.ts decides, the
 * console's `guides_strip_count` says how many (0 = no strip). Nothing is
 * drawn while no guide is published.
 */
export async function GuidesStrip({
  deal,
  categorySlug,
  via,
  className = "",
}: {
  deal?: DealType | null;
  categorySlug?: string | null;
  /** Where the strip stands, for the count. */
  via: "annonce" | "catalogue" | "home";
  className?: string;
}) {
  const settings = await getSettings();
  if (!settings.guides_enabled || settings.guides_strip_count <= 0) return null;
  const picked = guidesForListing(await publishedGuides(), { deal, categorySlug }, settings.guides_strip_count);
  if (picked.length === 0) return null;
  const t = await getTranslations("guides.strip");
  const headingId = `guides-strip-${via}`;

  return (
    <section className={`mt-12 ${className}`} aria-labelledby={headingId}>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-subtle">{t("eyebrow")}</p>
          <h2 id={headingId} className="mazed-h2 mt-1 text-[22px] text-foreground lg:text-[26px]">
            {t("title")}
          </h2>
        </div>
        <Link
          href={"/guides" as never}
          className="inline-flex items-center gap-1 text-[13px] font-bold text-foreground underline-offset-4 hover:underline"
        >
          {t("all")}
          <ArrowRight className="size-3.5 rtl:-scale-x-100" strokeWidth={2.4} aria-hidden />
        </Link>
      </div>
      {/* On a phone, one row that slides, smaller cards (the owner, 2026-12-04: « too
          big »): stacked full width, three guides took three screens. A grid from a tablet up. */}
      <ul
        className={`-mx-4 mt-5 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:scroll-px-0 sm:grid sm:grid-cols-2 sm:gap-x-5 sm:gap-y-7 sm:overflow-visible sm:px-0 sm:pb-0 ${picked.length >= 3 ? "lg:grid-cols-3" : ""} ${picked.length >= 4 ? "xl:grid-cols-4" : ""}`}
      >
        {picked.map((g) => (
          <li key={g.id} className="w-[64vw] max-w-[280px] shrink-0 snap-start sm:w-auto sm:max-w-none">
            <GuideCard guide={g} via={via} compact sizes="(min-width: 1024px) 30vw, (min-width: 640px) 45vw, 64vw" />
          </li>
        ))}
      </ul>
    </section>
  );
}
