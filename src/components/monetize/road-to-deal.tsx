import type { Locale } from "@/components/internationalization/config";
import { formatNumber, formatPercentage } from "@/lib/i18n/formatters";
import type { RoadToDeal, StepKey, WindowStats } from "@/lib/monetize/road-to-deal-pure";
import { cn } from "@/lib/utils";

import { fill, type MonetizeLabels } from "./format";
import { INK, LINE, MUTED } from "./listing-ui";

/**
 * Road to the first deal (2026-11-30): four steps with the last 7 and 30 days side by side, the weakest
 * one in red with its one fix, the ladder to break-even and profit, and how people arrive. Server
 * component, logical properties only (RTL), one column at 390px.
 */
type L = MonetizeLabels["roadToDeal"];
const RED = "text-[#C13515]";

const rwf = (n: number, locale: Locale) => `RWF ${formatNumber(Math.abs(n), locale, { notation: "compact", maximumFractionDigits: 1 })}`;
const signed = (n: number, locale: Locale) => (n < 0 ? `−${rwf(n, locale)}` : rwf(n, locale));

function Step({ k, l, w7, w30, weak, fix, openDeals, locale, L }: { k: StepKey; l: string; w7: WindowStats; w30: WindowStats; weak: boolean; fix: string | null; openDeals: number; locale: Locale; L: L }) {
  const n = (v: number) => formatNumber(v, locale);
  const pct = (v: number | null) => (v == null ? "—" : formatPercentage(v, locale));
  const big = (w: WindowStats) => (k === "tiktok" ? w.tiktok.posted : k === "brokers" ? w.brokers.asked : k === "viewings" ? w.viewings : w.paid);
  const lines = (w: WindowStats) => {
    if (k === "tiktok") return [fill(L.tiktokLine, { posted: n(w.tiktok.posted), failed: n(w.tiktok.failed) })];
    if (k === "brokers") {
      const b = w.brokers;
      return [fill(L.brokersLine, { asked: n(b.asked), answered: n(b.answered), answeredPct: pct(b.answeredRate) }), fill(L.availableLine, { available: n(b.available), availablePct: pct(b.availableRate), rented: n(b.rented), noReply: n(b.noReply) })];
    }
    return [fill(k === "viewings" ? L.viewingsLine : L.paidLine, { n: n(big(w)) })];
  };
  const reasons = w7.tiktok.reasons.slice(0, 3).map((r) => `${r.reason} ${n(r.n)}`).join(" · ");
  return (
    <div className={cn("flex flex-col rounded-xl border p-4", weak ? "border-[#C13515]" : LINE)}>
      <p className={cn("text-sm font-semibold", INK)}>{l}</p>
      {[w7, w30].map((w) => (
        <div key={w.days} className="mt-3">
          <p className={cn("flex items-baseline gap-2", INK)}>
            <span className="text-[28px] font-semibold leading-none tabular-nums">{n(big(w))}</span>
            <span className={cn("text-xs", MUTED)}>{w.days === 7 ? L.d7 : L.d30}</span>
          </p>
          {lines(w).map((t) => (
            <p key={t} className={cn("mt-1 text-xs tabular-nums", MUTED)}>
              {t}
            </p>
          ))}
        </div>
      ))}
      {k === "tiktok" && reasons && <p className={cn("mt-2 text-xs", MUTED)}>{fill(L.failedBy, { list: reasons })}</p>}
      {k === "paid" && openDeals > 0 && <p className={cn("mt-2 text-xs", MUTED)}>{fill(L.openDeals, { n: n(openDeals) })}</p>}
      {weak && fix && (
        <div className="mt-3 rounded-lg border-s-2 border-[#C13515] bg-[#FFF8F6] px-3 py-2 text-xs dark:bg-muted">
          <p className={cn("font-semibold", RED)}>{L.weakTag}</p>
          <p className={cn("mt-0.5", INK)}>
            <span className="font-semibold">{L.fixTag}: </span>
            {fix}
          </p>
        </div>
      )}
    </div>
  );
}

function LadderCard({ road, L, locale }: { road: RoadToDeal; L: L; locale: Locale }) {
  const { ladder } = road;
  const LL = L.ladder;
  const n = (v: number) => formatNumber(v, locale);
  const rentLabel = (kind: string, rent: number) => (kind === "median" ? `${LL.median} · ${rwf(rent, locale)}` : fill(LL.rentAt, { rent: rwf(rent, locale) }));
  const col = "rounded-xl border p-4";
  const best = ladder.rungs.at(-1);
  return (
    <div className="mt-4">
      <h3 className={cn("text-base font-semibold", INK)}>{LL.title}</h3>
      <p className={cn("mt-1 text-xs", MUTED)}>{fill(LL.fixed, { n: rwf(ladder.fixedMonthlyRwf, locale) })}</p>
      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
        <div className={cn(col, LINE)}>
          <p className={cn("text-sm font-semibold", INK)}>{LL.first}</p>
          <p className={cn("mt-2 text-xl font-semibold tabular-nums", ladder.firstDone ? "text-[#008A05]" : INK)}>{ladder.firstDone ? fill(LL.firstDone, { n: n(ladder.paidTotal) }) : LL.firstOpen}</p>
        </div>
        <div className={cn(col, LINE)}>
          <p className={cn("text-sm font-semibold", INK)}>{LL.ten}</p>
          <p className={cn("mt-2 text-xl font-semibold tabular-nums", INK)}>{fill(LL.tenLine, { n: n(Math.min(ladder.paidTotal, ladder.paidGoal)), goal: n(ladder.paidGoal) })}</p>
          <p className={cn("mt-1 text-xs", MUTED)}>{fill(LL.tenLeft, { n: n(ladder.tenLeft) })}</p>
        </div>
        <div className={cn(col, LINE)}>
          <p className={cn("text-sm font-semibold", INK)}>{LL.breakEven}</p>
          {ladder.rungs.map((r) => (
            <p key={r.rentKind} className="mt-2 text-xs tabular-nums">
              <span className={cn("block font-medium", INK)}>{rentLabel(r.rentKind, r.rentRwf)}</span>
              <span className={MUTED}>{fill(LL.breakLine, { deals: n(r.dealsToBreakEven), share: rwf(r.shareRwf, locale) })}</span>
            </p>
          ))}
        </div>
        <div className={cn(col, LINE)}>
          <p className={cn("text-sm font-semibold", INK)}>{LL.profit}</p>
          {ladder.rungs.map((r) => (
            <p key={r.rentKind} className="mt-2 text-xs tabular-nums">
              <span className={cn("block font-medium", INK)}>{rentLabel(r.rentKind, r.rentRwf)}</span>
              <span className={r.profitAt10Rwf >= 0 ? "text-[#008A05]" : RED}>{fill(LL.profitLine, { profit: signed(r.profitAt10Rwf, locale) })}</span>
            </p>
          ))}
          {best && <p className={cn("mt-3 text-xs", MUTED)}>{fill(LL.extra, { share: rwf(best.profitPerExtraDealRwf, locale) })}</p>}
        </div>
      </div>
    </div>
  );
}

export function RoadToDealSection({ road, labels, locale }: { road: RoadToDeal; labels: MonetizeLabels; locale: Locale }) {
  const L = labels.roadToDeal;
  const fixes = L.fix as Record<string, string>;
  const steps = L.steps as Record<StepKey, string>;
  const a = road.arrival;
  const n = (v: number) => formatNumber(v, locale);
  return (
    <section aria-labelledby="road-to-deal-title" className="pb-10">
      <h2 id="road-to-deal-title" className={cn("text-[22px] font-semibold leading-tight", INK)}>
        {L.title}
      </h2>
      <p className={cn("mt-1 text-sm", MUTED)}>{L.subtitle}</p>
      {road.tiktokLoggedOut && (
        <p role="alert" className={cn("mt-3 rounded-lg border-s-2 border-[#C13515] bg-[#FFF8F6] px-3 py-2 text-sm font-semibold dark:bg-muted", RED)}>
          {L.loggedOut}
        </p>
      )}
      <div className="mt-4 grid grid-cols-1 items-start gap-3 md:grid-cols-2 lg:grid-cols-4">
        {(["tiktok", "brokers", "viewings", "paid"] as const).map((k) => (
          <Step key={k} k={k} l={steps[k]} w7={road.w7} w30={road.w30} weak={road.weakest.step === k && road.weakest.fix !== "keepGoing"} fix={road.weakest.step === k ? (fixes[road.weakest.fix] ?? null) : null} openDeals={road.openDeals} locale={locale} L={L} />
        ))}
      </div>
      <LadderCard road={road} L={L} locale={locale} />
      <div className={cn("mt-4 border-t pt-3 text-xs leading-5", LINE)}>
        <p className={cn("font-semibold", INK)}>{L.arrival.title}</p>
        <p className={cn("tabular-nums", MUTED)}>
          {a.chats
            ? fill(L.arrival.line, { chats: n(a.chats), code: n(a.code), codePct: a.codeShare == null ? "—" : formatPercentage(a.codeShare, locale), media: n(a.media), tiktok: n(a.tiktok), text: n(a.text) })
            : L.arrival.none}
        </p>
        <p className={cn("tabular-nums", MUTED)}>{a.callChats > 0 ? fill(L.arrival.calls, { n: n(a.callChats) }) : L.arrival.callsSoon}</p>
      </div>
    </section>
  );
}
