import type { Locale } from "@/components/internationalization/config";
import { formatDate, formatNumber, formatPercentage } from "@/lib/i18n/formatters";
import type { PricingCard as View } from "@/lib/pricing/model-card-pure";
import { cn } from "@/lib/utils";

import { fill, type MonetizeLabels } from "./format";
import { INK, LINE, MUTED } from "./listing-ui";

/**
 * The price model's report card (docs/pricing.md): how far off it is on the newest homes, how often the 80%
 * range holds, how many homes stand behind each area, and when it was last trained. Shown only when a model
 * is saved (WaState `price-model:v1`); no model, no card.
 */
export function PricingCard({ pricing, labels, locale }: { pricing: View | null | undefined; labels: MonetizeLabels; locale: Locale }) {
  if (!pricing) return null;
  const L = labels.pricing;
  const stats: [string, string][] = [
    [L.mdape, formatPercentage(pricing.mdape, locale)],
    ...(pricing.within20 != null ? ([[L.within20, formatPercentage(pricing.within20, locale)]] as [string, string][]) : []),
    ...(pricing.coverage80 != null ? ([[L.coverage, formatPercentage(pricing.coverage80, locale)]] as [string, string][]) : []),
    [L.homes, formatNumber(pricing.rows, locale)],
    ...(pricing.monthsOfHistory != null ? ([[L.months, formatNumber(Math.round(pricing.monthsOfHistory * 10) / 10, locale)]] as [string, string][]) : []),
    ...(pricing.trainedAt ? ([[L.trained, formatDate(new Date(pricing.trainedAt), locale, { year: undefined, month: "short", day: "numeric" })]] as [string, string][]) : []),
  ];
  return (
    <section className={cn("mt-6 rounded-xl border bg-white p-4 dark:bg-background", LINE)}>
      <h2 className={cn("text-base font-semibold", INK)}>{L.title}</h2>
      <p className={cn("mt-0.5 text-sm", MUTED)}>{L.sub}</p>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-3">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt className={MUTED}>{label}</dt>
            <dd className={cn("font-semibold tabular-nums", INK)}>{value}</dd>
          </div>
        ))}
      </dl>
      {pricing.topAreas.length > 0 && (
        <div className="mt-3 text-sm">
          <p className={MUTED}>{L.areas}</p>
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {pricing.topAreas.map((a) => (
              <li key={a.sector} className={INK}>
                <span className="capitalize">{a.sector.split("/").pop()}</span> <span className={cn("tabular-nums", MUTED)}>{fill(L.homesN, { n: formatNumber(a.n, locale) })}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className={cn("mt-3 text-xs", MUTED)}>{L.note}</p>
    </section>
  );
}
