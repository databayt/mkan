/**
 * The 48-hour rule (2026-11-09): a broker's "available" is a warm lead for two days, not for a week.
 * Last week 4 of 4 "available" answers reached nobody and the tenants went cold. So, once Abdout turns
 * it on, the line itself does two things and nothing else:
 *
 *   at the next sweep after the yes → the tenant gets the deal sheet ("when can you come?")
 *   24 h after the yes         → one nudge, if the tenant has not named a time yet
 *
 * After 48 h the lead is a person's. Pure, so the test reads every branch; the sweep is deal-48h.ts.
 * The switch is WaState `deal-48h` and reads as OFF when the row is missing or unreadable.
 */
export const DEAL_48H_KEY = "deal-48h";
/** When a chat's sheet for one home was queued, on any channel (deal.ts sendDealSheet). */
export const sheetSentKey = (taskId: string, listingId: number): string => `deal-sheet:${taskId}:${listingId}`;

/**
 * The sheet already queued for this yes, else null. A sheet from before the yes does not count. `marked` is
 * sendDealSheet's own note, the only trace of a TikTok one; `outbox` is the WhatsApp row.
 */
export function sheetSentAt(marked: string | null | undefined, outbox: Date | null | undefined, answeredAt: Date, skipped?: Date | null): Date | null {
  // A sheet the outbox dropped as stale (the Mac was asleep past 20 h) never reached the tenant, yet sendDealSheet
  // had already written its note: with no sent or queued row beside it, the note must not count, or the sweep never
  // sends the sheet again and the tenant hears nothing for the whole 48 hours (K6952, 2026-12-08).
  if (skipped && skipped.getTime() >= answeredAt.getTime() && !outbox) return null;
  const at = marked ? new Date(marked) : null;
  if (at && at.getTime() >= answeredAt.getTime()) return at;
  return outbox ?? null;
}
export const NUDGE_AFTER_MS = 24 * 3_600_000;
export const RULE_WINDOW_MS = 48 * 3_600_000;

export const asOn = (value: unknown): boolean => (value as { mode?: unknown } | null)?.mode === "on";

/** A tenant who wrote this recently is mid-conversation: the nudge waits for a quiet spell instead of cutting in. */
export const LIVE_CHAT_MS = 6 * 3_600_000;

/**
 * Is there nothing to chase? Only a deal, or a viewing time the tenant named, ends the rule. A tenant who merely wrote
 * after the sheet ("thanks", a question) has not named a time: 8 of 11 stalled yeses did exactly that and were never
 * nudged. They count as acting only while the conversation is live.
 */
export function tenantActedOn(i: { deal: boolean; timeNamed: boolean; sheetAt: Date | null; wroteAt: Date | null; now: Date }): boolean {
  if (i.deal || i.timeNamed) return true;
  return !!i.sheetAt && !!i.wroteAt && i.wroteAt > i.sheetAt && i.now.getTime() - i.wroteAt.getTime() < LIVE_CHAT_MS;
}

/**
 * A tenant just asked when they can come to a home that is confirmed free is not also told "still waiting on the broker"
 * about other homes: on 2026-12-30 all nine day-old, unbooked yeses that had been asked got such lines within 48 h of the question.
 * A broker's yes or "taken" still goes. `askedAt` is the newest deal sheet or nudge to that number.
 */
export const holdsPendingNotice = (askedAt: Date | null | undefined, now: Date): boolean => !!askedAt && now.getTime() - askedAt.getTime() < RULE_WINDOW_MS;

export type Plan48 = { do: "sheet" | "nudge" } | { do: "none"; why: "off" | "window" | "stale" | "too-early" | "done" | "tenant-acted" };

export function plan48h(i: {
  on: boolean;
  /** When the broker said the home is free. */
  answeredAt: Date;
  now: Date;
  /** The deal sheet reached (or is queued for) the tenant. */
  sheetSent: boolean;
  nudged: boolean;
  /** The tenant named a time, a viewing is booked or an intro started: nothing to chase. */
  tenantActed: boolean;
  /** The send window (outbox-pure inSendWindow). */
  inWindow: boolean;
}): Plan48 {
  if (!i.on) return { do: "none", why: "off" };
  if (i.tenantActed) return { do: "none", why: "tenant-acted" };
  const age = i.now.getTime() - i.answeredAt.getTime();
  if (age < 0) return { do: "none", why: "too-early" };
  if (age >= RULE_WINDOW_MS) return { do: "none", why: "stale" };
  if (!i.inWindow) return { do: "none", why: "window" };
  // Late is better than never: a sheet the first sweeps missed still goes inside the 48 hours.
  if (!i.sheetSent) return { do: "sheet" };
  if (age >= NUDGE_AFTER_MS && !i.nudged) return { do: "nudge" };
  return { do: "none", why: i.nudged ? "done" : "too-early" };
}

/**
 * A home called taken after its viewing was booked and before the viewing's time: no reminder and no "how did it
 * go?" for it. A loss on record from before the booking is an old one the booking overrode.
 */
export const takenBeforeViewing = (lostAt: Date | null | undefined, bookedAt: Date, scheduledFor: Date): boolean =>
  !!lostAt && lostAt.getTime() > bookedAt.getTime() && lostAt.getTime() < scheduledFor.getTime();

/** A BrokerRequest, as far as the 48-hour sweep reads it. */
export type AskRow = {
  id: string;
  listingId: number;
  taskId: string | null;
  status: string;
  respondedAt: Date | null;
};

/** One tenant's chance at the rule: the request to key its state on, and when the broker said yes. */
export type Candidate = { row: AskRow; answeredAt: Date };

/**
 * Which requests the sweep looks at. A request counts when it is AVAILABLE and the broker's yes fell inside
 * the window. No consentAt is asked for: an ask handed on to a second broker is created without one
 * (broker.ts askNext), and a request only ever exists after the tenant said yes to asking. A tenant who
 * joined someone else's ask has no respondedAt of their own: the yes on the same home answers them. A tenant whose
 * broker still has a terms ask open (`openTerms` = "taskId:listingId") is left to the intro. One per
 * tenant and home; the earliest yes wins.
 */
export function selectAsks(rows: AskRow[], openTerms: ReadonlySet<string>, now: Date): Candidate[] {
  const cutoff = now.getTime() - RULE_WINDOW_MS;
  const yes = new Map<number, Date>();
  for (const r of rows) {
    if (r.status !== "AVAILABLE" || !r.respondedAt || r.respondedAt.getTime() < cutoff) continue;
    const seen = yes.get(r.listingId);
    if (!seen || r.respondedAt < seen) yes.set(r.listingId, r.respondedAt);
  }
  const out: Candidate[] = [];
  const seen = new Set<string>();
  for (const r of [...rows].sort((a, b) => a.id.localeCompare(b.id))) {
    if (r.status !== "AVAILABLE" || !r.taskId) continue;
    const answeredAt = r.respondedAt ?? yes.get(r.listingId);
    if (!answeredAt || answeredAt.getTime() < cutoff) continue;
    const pair = `${r.taskId}:${r.listingId}`;
    if (openTerms.has(pair) || seen.has(pair)) continue;
    seen.add(pair);
    out.push({ row: r, answeredAt });
  }
  return out.sort((a, b) => a.answeredAt.getTime() - b.answeredAt.getTime());
}
