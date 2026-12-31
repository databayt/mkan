import { viewingLabel } from "@/components/agent/deal-pure";
import { isTtPhone } from "@/components/agent/tiktok-channel-pure";
import type { Locale } from "@/components/internationalization/config";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { markDealPaid, sendMomoShareRequest, sendShareRequest } from "@/lib/actions/monetize-actions";
import { formatNumber } from "@/lib/i18n/formatters";
import { nextStepOf, type DealRow, type FirstTen } from "@/lib/monetize/deal-pipeline";
import type { HeldIntro } from "@/lib/monetize/deals";
import type { AskBoard } from "@/lib/monetize/viewing-asks-pure";
import { cn } from "@/lib/utils";

import { fill, type MonetizeLabels } from "./format";
import { GRADIENT, INK, LINE, MUTED } from "./listing-ui";

/**
 * The deals and their next step, for an admin only (page.tsx loads them for admins): who Mkan waits
 * on, for how long, and the two taps that move the money — send the share request once a lease is
 * signed, mark it paid once the money is in. Plain forms on server actions: no client bundle.
 */
const RWF = (n: number, locale: Locale) => `${formatNumber(Math.round(n), locale)} RWF`;
const SUBMIT = "h-10 rounded-[10px] border-0 px-4 text-sm font-semibold text-white hover:opacity-95";

export function DealsSection({ deals, asks = null, labels, locale, payoutSet, held = [], momoMode = null, firstTen = null }: { deals: DealRow[]; labels: MonetizeLabels; locale: Locale; payoutSet: boolean; held?: HeldIntro[]; momoMode?: "sandbox" | "production" | null; firstTen?: FirstTen | null; asks?: AskBoard | null }) {
  const L = labels.deals;
  const now = new Date();
  const timeOf = (iso: string) => viewingLabel(new Date(iso), locale === "ar" || locale === "rw" || locale === "fr" ? locale : "en");
  return (
    <section id="deals" aria-labelledby="deals-title" className="scroll-mt-28 pb-10">
      <h2 id="deals-title" className={cn("text-[22px] font-semibold leading-tight", INK)}>
        {L.title}
      </h2>
      <p className={cn("mt-1 text-sm", MUTED)}>{L.subtitle}</p>
      {firstTen && (
        // The first 10 (2026-11-15): Abdout goes to every viewing until 10 deals are paid — how far, and what each left.
        <div className={cn("mt-4 rounded-xl border p-4", LINE)}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className={cn("text-base font-semibold", INK)}>{L.firstTen.title}</p>
            <p className={cn("text-base font-semibold tabular-nums", INK)}>{fill(L.firstTen.paid, { paid: formatNumber(firstTen.paid, locale), target: formatNumber(firstTen.target, locale) })}</p>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full rounded-full bg-foreground" style={{ width: `${Math.min(100, (firstTen.paid / firstTen.target) * 100)}%` }} />
          </div>
          <dl className={cn("mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm md:grid-cols-4", MUTED)}>
            <div><dt>{L.firstTen.open}</dt><dd className={cn("font-medium tabular-nums", INK)}>{formatNumber(firstTen.open, locale)}</dd></div>
            <div><dt>{L.firstTen.revenue}</dt><dd className={cn("font-medium tabular-nums", INK)}>{RWF(firstTen.revenue, locale)}</dd></div>
            <div><dt>{L.firstTen.trips}</dt><dd className={cn("font-medium tabular-nums", INK)}>{RWF(firstTen.tripCosts, locale)}</dd></div>
            <div><dt>{L.firstTen.net}</dt><dd className={cn("font-medium tabular-nums", INK)}>{firstTen.netPerDeal == null ? L.firstTen.netNone : RWF(firstTen.netPerDeal, locale)}</dd></div>
          </dl>
          <p className={cn("mt-2 text-xs", MUTED)}>{L.firstTen.note}</p>
        </div>
      )}
      {held.length > 0 && (
        <div className="mt-4 rounded-xl border border-[#C13515] p-4">
          <p className={cn("text-base font-semibold", INK)}>{L.held.title}</p>
          <ul className="mt-2 flex flex-col gap-3">
            {held.map((h) => (
              <li key={`${h.ref}-${h.since}`}>
                <p className={cn("text-sm font-medium", INK)}>{fill(L.held.line, { ref: h.ref, broker: h.broker, n: formatNumber(h.tenants.length, locale), who: h.tenants.join(", ") || L.none })}</p>
                <p className={cn("mt-1 text-xs", MUTED)}>{h.why === "off" ? L.held.off : L.held.tries}</p>
                <a href={h.chat} className="mt-1 inline-block text-xs underline" target="_blank" rel="noreferrer">
                  {L.held.send}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      {asks && <ViewingAsks board={asks} labels={labels} locale={locale} timeOf={timeOf} />}
      {deals.length === 0 ? (
        <p className={cn("mt-4 rounded-xl border px-4 py-3 text-sm", LINE, MUTED)}>{L.empty}</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {deals.map((d) => {
            const next = nextStepOf(d, now);
            const money = next.key === "sendShare" || next.key === "askCommission" || next.key === "awaitPayment";
            return (
              <li key={d.id} className={cn("rounded-xl border p-4", money ? "border-[#222222] dark:border-foreground" : LINE)}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className={cn("text-base font-semibold", INK)}>
                    K{d.listingId} · {d.title}
                  </p>
                  <p className={cn("text-xs", MUTED)}>
                    {d.intro ? L.intro : L.relay} · {L.status[d.status]} · {fill(L.waited, { n: formatNumber(next.days, locale) })}
                  </p>
                </div>
                <p className={cn("mt-1 text-sm font-medium", money ? "text-[#C13515]" : INK)}>{L.next[next.key]}</p>
                {d.viewingAt && <p className={cn("mt-1 text-xs tabular-nums", MUTED)}>{fill(L.viewingAt, { time: timeOf(d.viewingAt) })}</p>}
                <p className={cn("mt-1 text-xs tabular-nums", MUTED)}>
                  {L.tenant}: {d.tenantPhone ?? L.none} · {L.broker}: {d.broker ?? L.none}
                  {d.brokerPhone ? ` (${d.brokerPhone})` : ""} · {L.share}: {d.mkanShare ? RWF(d.mkanShare, locale) : L.shareUnknown}
                </p>
                {(next.key === "sendShare" || next.key === "askCommission") && (
                  <form action={sendShareRequest} className="mt-3 flex flex-wrap items-end gap-2">
                    <input type="hidden" name="dealId" value={d.id} />
                    <Input
                      name="amountRwf"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      required={!d.mkanShare}
                      defaultValue={d.mkanShare ?? undefined}
                      aria-label={L.amount}
                      placeholder={L.amount}
                      className="h-10 w-40 rounded-[10px] text-sm"
                    />
                    <Button type="submit" className={SUBMIT} style={{ background: GRADIENT }}>
                      {L.sendShare}
                    </Button>
                  </form>
                )}
                {momoMode && (next.key === "sendShare" || next.key === "askCommission" || next.key === "awaitPayment") && (
                  <form action={sendMomoShareRequest} className="mt-3 flex flex-wrap items-end gap-2">
                    <input type="hidden" name="dealId" value={d.id} />
                    <Input name="amountRwf" type="number" inputMode="numeric" min={1} defaultValue={d.mkanShare ?? undefined} aria-label={L.amount} placeholder={L.amount} className="h-10 w-40 rounded-[10px] text-sm" />
                    <Button type="submit" variant="outline" className="h-10 rounded-[10px] px-4 text-sm font-semibold">
                      {L.momoRequest}
                    </Button>
                    {momoMode === "sandbox" && <span className={cn("text-xs", MUTED)}>{L.momoSandbox}</span>}
                  </form>
                )}
                {(next.key === "awaitPayment" || next.key === "sendShare") && (
                  <form action={markDealPaid} className="mt-3 flex flex-wrap items-end gap-2">
                    <input type="hidden" name="dealId" value={d.id} />
                    <Input
                      name="amountRwf"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      defaultValue={d.mkanShare ?? undefined}
                      aria-label={L.amount}
                      placeholder={L.amount}
                      className="h-10 w-40 rounded-[10px] text-sm"
                    />
                    <Button type="submit" variant="outline" className="h-10 rounded-[10px] px-4 text-sm font-semibold">
                      {L.markPaid}
                    </Button>
                  </form>
                )}
                {(next.key === "sendShare" || next.key === "askCommission") && !payoutSet && <p className={cn("mt-2 text-xs", MUTED)}>{L.payoutMissing}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The asks that are not a booked viewing yet: one per tenant and home. No second Yes here — a draft the admin sends, nothing more. */
function ViewingAsks({ board, labels, locale, timeOf }: { board: AskBoard; labels: MonetizeLabels; locale: Locale; timeOf: (iso: string) => string }) {
  const L = labels.deals.asks;
  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className={cn("text-base font-semibold", INK)}>{L.title}</h3>
        <p className={cn("text-xs tabular-nums", MUTED)}>{fill(L.count, { n: formatNumber(board.open.length, locale) })}</p>
      </div>
      <p className={cn("mt-1 text-xs", MUTED)}>{L.subtitle}</p>
      {board.open.length === 0 ? (
        <p className={cn("mt-2 rounded-xl border px-4 py-3 text-sm", LINE, MUTED)}>{L.empty}</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-3">
          {board.open.map((a) => (
            <li key={a.key} className={cn("rounded-xl border p-4", LINE)}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className={cn("text-base font-semibold", INK)}>K{a.listingId}</p>
                <p className={cn("text-xs", MUTED)}>{fill(labels.deals.waited, { n: formatNumber(a.days, locale) })}</p>
              </div>
              <p className={cn("mt-1 text-sm font-medium", a.passed ? "text-[#C13515]" : INK)}>{L.next[a.next]}</p>
              <p className={cn("mt-1 text-xs tabular-nums", MUTED)}>
                {a.time ? fill(a.timeBy === "tenant" ? L.time : L.offered, { time: timeOf(a.time) }) : L.noTime}
                {/* i18n-exempt: brand name */}
                {a.passed ? ` · ${L.passed}` : ""} · {L.tenant}: {isTtPhone(a.phone) ? "TikTok" : (a.phone ?? labels.deals.none)} · {fill(L.chat, { id: a.taskId.slice(-6) })}
                {a.merged > 1 || a.chats > 1 ? ` · ${fill(L.merged, { n: formatNumber(a.merged, locale), chats: formatNumber(a.chats, locale) })}` : ""}
              </p>
              <p className={cn("mt-1 text-xs", MUTED)}>{fill(L.stoppedAt, { step: L.stop[a.stop] })}</p>
              {a.followUp && a.phone && (
                <details className="mt-2">
                  <summary className={cn("cursor-pointer text-xs underline", INK)}>{L.draft}</summary>
                  <p dir="auto" className={cn("mt-1 text-sm", INK)}>{a.followUp}</p>
                  {isTtPhone(a.phone) ? (
                    <p className={cn("mt-1 text-xs", MUTED)}>{L.tiktok}</p>
                  ) : (
                    <a href={`https://wa.me/${a.phone.replace(/\D/g, "")}?text=${encodeURIComponent(a.followUp)}`} className="mt-1 inline-block text-xs underline" target="_blank" rel="noreferrer">
                      {L.open}
                    </a>
                  )}
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {board.notReal.map((n) => (
        <p key={n.why} className={cn("mt-2 text-xs", MUTED)}>
          {fill(L[n.why], { n: formatNumber(n.asks, locale), homes: n.homes.join(", ") })}
        </p>
      ))}
    </div>
  );
}
