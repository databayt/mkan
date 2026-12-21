import type { Locale } from "@/components/internationalization/config";
import { formatNumber, formatPercentage } from "@/lib/i18n/formatters";
import { ROAD, stat, waitText, type ActKey, type Ladder, type Stage, type WindowLadder } from "@/lib/monetize/ladder-pure";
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

/**
 * The one-unit ladder (ladder-pure.ts): a tenant x a home, counted once per stage, 7 and 30 days side by side,
 * the worst stage with its one action, the math line, the biggest +10 points lever and the free-viewings bar.
 * One column at 390px: every stage is a row, the two windows are two number columns.
 */
function FunnelCard({ funnel, L, locale }: { funnel: Ladder; L: L; locale: Locale }) {
  const F = L.funnel;
  const n = (v: number) => formatNumber(v, locale);
  const one = (v: number) => formatNumber(v, locale, { maximumFractionDigits: 1 });
  const pct = (v: number | null) => (v == null ? "—" : formatPercentage(v, locale));
  const stages = F.stages as Record<Stage, string>;
  const acts = F.act as Record<ActKey, string>;
  const { math } = funnel;
  const top = Math.max(1, ...ROAD.map((s) => stat(funnel.w30, s).n));
  const cell = (w: WindowLadder, s: (typeof ROAD)[number]) => {
    const x = stat(w, s);
    const wait = waitText(x.medianWaitMs);
    return (
      <div className="min-w-[5.5rem] text-end tabular-nums">
        <p className={cn("text-xl font-semibold leading-none", INK)}>{n(x.n)}</p>
        {x.conv != null && <p className={cn("mt-1 text-xs", MUTED)}>{pct(x.conv)}</p>}
        {wait && <p className={cn("text-xs", MUTED)}>{fill(F.wait, { wait })}</p>}
      </div>
    );
  };
  const calls30 = funnel.w30.calls;
  const rent = math.revenue.typicalRentRwf;
  return (
    <div className="mt-4 rounded-xl border p-4">
      <h3 className={cn("text-base font-semibold", INK)}>{F.title}</h3>
      <p className={cn("mt-1 text-xs", MUTED)}>{F.note}</p>
      <div className={cn("mt-3 flex justify-end gap-3 text-xs font-semibold", MUTED)}>
        <span className="min-w-[5.5rem] text-end">{L.d7}</span>
        <span className="min-w-[5.5rem] text-end">{L.d30}</span>
      </div>
      <ol className="m-0 flex list-none flex-col [&>li]:mt-0">
        {ROAD.map((s) => {
          const weak = funnel.worst?.stage === s;
          const x30 = stat(funnel.w30, s);
          return (
            <li key={s} className={cn("flex flex-col gap-1 border-t py-3", LINE, weak && "border-s-2 border-s-[#C13515] ps-3")}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className={cn("text-sm font-semibold", weak ? RED : INK)}>{stages[s]}</p>
                  {s === "picked" && x30.persons != null && (
                    <p className={cn("text-xs tabular-nums", MUTED)}>{fill(F.pickedLine, { persons: n(stat(funnel.w7, "picked").persons ?? 0), homes: n(stat(funnel.w7, "picked").n) })}</p>
                  )}
                  <div className="mt-2 h-1.5 w-full max-w-[16rem] rounded-full bg-muted" aria-hidden>
                    <div className="h-full rounded-full bg-[#222222] dark:bg-foreground" style={{ width: `${Math.max(2, Math.round((x30.n / top) * 100))}%` }} />
                  </div>
                </div>
                {cell(funnel.w7, s)}
                {cell(funnel.w30, s)}
              </div>
              {weak && funnel.worst && (
                <div className="rounded-lg border-s-2 border-[#C13515] bg-[#FFF8F6] px-3 py-2 text-xs dark:bg-muted">
                  <p className={cn("font-semibold", RED)}>{F.weakTag}</p>
                  <p className={cn("mt-0.5", INK)}>{acts[funnel.worst.stage]}</p>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {calls30.gsm + calls30.whatsapp > 0 && (
        <p className={cn("border-t pt-3 text-xs tabular-nums", LINE, MUTED)}>
          <span className={cn("font-semibold", INK)}>{stages.calls}: </span>
          {fill(F.callsLine, { gsm: n(funnel.w7.calls.gsm), whatsapp: n(funnel.w7.calls.whatsapp) })} · {L.d7}
        </p>
      )}
      <div className={cn("mt-3 border-t pt-3 text-xs leading-5", LINE)}>
        <p className={cn("tabular-nums", INK)}>
          {fill(F.math, {
            people: n(math.peoplePerWeek),
            picked: pct(math.convs.picked),
            homes: one(math.homesPerPicker),
            free: pct(math.convs.free),
            time: pct(math.convs.time),
            booked: pct(math.convs.booked),
            expected: one(math.expectedBookedPerWeek),
          })}
        </p>
        <p className={cn("mt-1 tabular-nums", MUTED)}>{math.bestLever ? fill(F.lever, { stage: stages[math.bestLever.stage], gain: one(math.bestLever.gainPerWeek) }) : F.leverNone}</p>
      </div>
      <div className={cn("mt-3 border-t pt-3", LINE)}>
        <div className="flex items-baseline justify-between gap-3">
          <p className={cn("text-sm font-semibold", INK)}>{fill(F.free.title, { n: n(math.free.threshold) })}</p>
          <p className={cn("text-xs tabular-nums", MUTED)}>{fill(F.free.line, { booked: n(math.free.booked30), n: n(math.free.threshold) })}</p>
        </div>
        <div className="mt-2 h-2 w-full rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={math.free.threshold} aria-valuenow={Math.min(math.free.booked30, math.free.threshold)}>
          <div className={cn("h-full rounded-full", math.free.reached ? "bg-[#008A05]" : "bg-[#222222] dark:bg-foreground")} style={{ width: `${Math.round(math.free.progress * 100)}%` }} />
        </div>
        <p className={cn("mt-2 text-xs tabular-nums", MUTED)}>
          {math.free.reached ? `${F.free.reached} ` : ""}
          {math.revenue.monthlyRwf != null && math.revenue.viewedToMoved != null && math.revenue.sharePerDealRwf != null && rent != null
            ? fill(F.revenue, { booked: one(math.revenue.bookedPerWeek), rate: pct(math.revenue.viewedToMoved), share: rwf(math.revenue.sharePerDealRwf, locale), rent: rwf(rent, locale), monthly: rwf(math.revenue.monthlyRwf, locale) })
            : F.revenueNone}
        </p>
      </div>
    </div>
  );
}

/** The free matchmaker in four numbers (mkan#177): who wrote, who got a number, who talked, who moved in. */
function MatchCard({ road, L, locale }: { road: RoadToDeal; L: L; locale: Locale }) {
  const M = L.match;
  const n = (v: number) => formatNumber(v, locale);
  const people = (w: "w7" | "w30") => (road.funnel ? stat(road.funnel[w], "people").n : null);
  const moved = (w: "w7" | "w30") => (road.funnel ? stat(road.funnel[w], "moved").n : null);
  const cells = [
    { label: M.people, w7: people("w7"), w30: people("w30") },
    { label: M.connected, w7: road.w7.connected, w30: road.w30.connected },
    { label: M.talked, w7: road.w7.talked, w30: road.w30.talked },
    { label: M.moved, w7: moved("w7"), w30: moved("w30") },
  ];
  return (
    <div className="mt-4 rounded-xl border p-4">
      <h3 className={cn("text-base font-semibold", INK)}>{M.title}</h3>
      <p className={cn("mt-1 text-xs", MUTED)}>{M.note}</p>
      <dl className="mt-3 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {cells.map((c) => (
          <div key={c.label}>
            <dt className={cn("text-sm font-semibold", INK)}>{c.label}</dt>
            <dd className={cn("mt-1 text-[28px] font-semibold leading-none tabular-nums", INK)}>{c.w7 == null ? "—" : n(c.w7)}</dd>
            <dd className={cn("mt-1 text-xs tabular-nums", MUTED)}>
              {L.d7} · {L.d30}: {c.w30 == null ? "—" : n(c.w30)}
            </dd>
          </div>
        ))}
      </dl>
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
      {L.match && <MatchCard road={road} L={L} locale={locale} />}
      <div className="mt-4 grid grid-cols-1 items-start gap-3 md:grid-cols-2 lg:grid-cols-4">
        {(["tiktok", "brokers", "viewings", "paid"] as const).map((k) => (
          <Step key={k} k={k} l={steps[k]} w7={road.w7} w30={road.w30} weak={road.weakest.step === k && road.weakest.fix !== "keepGoing"} fix={road.weakest.step === k ? (fixes[road.weakest.fix] ?? null) : null} openDeals={road.openDeals} locale={locale} L={L} />
        ))}
      </div>
      {road.funnel && L.funnel && <FunnelCard funnel={road.funnel} L={L} locale={locale} />}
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
