/**
 * One ladder for the whole business (2026-12-09, #130). Three "broker yes" rates existed (the weekly
 * report 64% per picked home, `agent:funnel` 8/14, 15/143 per request row) because each counted a
 * different unit. This is the one unit: a tenant x a home, the key `taskId:listingId` (deal-event-pure.ts
 * dealKey), counted once per stage. /monetize (road-to-deal.tsx) and the WhatsApp numbers
 * (loop-numbers-pure.ts) both read this file, so the page and the phone cannot disagree.
 *
 * Stages, in order:
 *   calls   a call that became a chat (AgentEvent call_nudge; payload.source gsm vs whatsapp, none = whatsapp). An
 *           entrance beside the road, never a step of it: one per person (taskId), no conversion.
 *   people  real persons with a message in the window (REAL_PERSON, one per profile) - the weekly report's number.
 *   picked  the tenant picked a home and said yes to asking (BrokerRequest.consentAt).
 *   free    a broker said the home is free (BrokerRequest AVAILABLE with respondedAt), once per key however many
 *           brokers were asked.
 *   time    a time was named for the viewing. CHOICE: AgentEvent viewing_proposed carrying payload.at (or the
 *           book_viewing tool) - the only durable record of it. The TIME_PROPOSED deal event is a feed line and
 *           a CRM op, written nowhere the database can be asked, and offer_viewing_slots is an offer, not a choice.
 *   booked  a ListingVisit or a Deal exists for the key.
 *   viewed  Deal VIEWED / SIGNED / PAID.
 *   moved   Deal SIGNED / PAID (moved in).
 *
 * A key that reached a stage reached every stage before it (a booked key with no recorded yes is counted as
 * picked and free), so conversions never exceed what the stage before could hand over - except people ->
 * picked, where one person may pick several homes (its conversion counts people, see StageStat). A stage is counted in a window by the time it was reached
 * (an unstamped stage borrows the next stamp that is known). Pure: the queries are ladder.ts.
 */
import { pathToMoney } from "./path";
import { dealKey } from "@/components/agent/deal-event-pure";

const DAY = 86_400_000;
const HOUR = 3_600_000;

export const STAGES = ["calls", "people", "picked", "free", "time", "booked", "viewed", "moved"] as const;
export type Stage = (typeof STAGES)[number];
/** The road: the stages with a conversion from the one before (calls stands beside it). */
export const ROAD = ["people", "picked", "free", "time", "booked", "viewed", "moved"] as const;
type Road = (typeof ROAD)[number];
/** The stages whose conversion decides "booked": what the weekly lever is chosen among. */
export const TO_BOOKED = ["picked", "free", "time", "booked"] as const;

export const FREE_UNTIL_DEFAULT = 20;
/** The lever's step: +10 percentage points. */
export const LEVER_PP = 0.1;
/** A stage whose previous stage has fewer keys than this is not judged (one chat is not a rate). */
export const MIN_PREV = 3;
/** The worst stage names an action only when its conversion is under this. */
export const ACT_BELOW = 0.7;

/** MKAN_FREE_UNTIL_VIEWINGS as a number; unset, empty or nonsense = 20. */
export function freeUntilFrom(env: string | undefined): number {
  const n = Number(env ?? FREE_UNTIL_DEFAULT);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : FREE_UNTIL_DEFAULT;
}

// -- Raw rows, as ladder.ts selects them -----------------------------------------------------------

export interface TaskFact {
  taskId: string;
  /** One per person: the profile id (a profile-less task is its own person). */
  personKey: string;
  /** The first and the last message the person wrote. */
  firstAt: Date;
  lastAt: Date;
}
export interface CallFact {
  taskId: string;
  source: string | null;
  at: Date;
}
export interface RequestFact {
  taskId: string | null;
  listingId: number;
  consentAt: Date | null;
  status: string;
  respondedAt: Date | null;
}
export interface SlotFact {
  taskId: string;
  payload: unknown;
  createdAt: Date;
}
export interface VisitFact {
  taskId: string | null;
  listingId: number;
  createdAt: Date;
}
export interface DealFact {
  taskId: string | null;
  listingId: number;
  status: string;
  createdAt: Date;
  signedAt: Date | null;
  updatedAt: Date;
  visit: { occurredAt: Date | null; scheduledFor: Date } | null;
}

export interface LadderInput {
  now: number;
  /** Real people's chats only (team.ts REAL_PERSON, e2e fixtures out). Everything below is dropped when its task is not here. */
  tasks: readonly TaskFact[];
  calls: readonly CallFact[];
  requests: readonly RequestFact[];
  slots: readonly SlotFact[];
  visits: readonly VisitFact[];
  deals: readonly DealFact[];
  /** Viewings booked in 30 days after which the line stops being free (MKAN_FREE_UNTIL_VIEWINGS). */
  freeUntil?: number;
  typicalRentRwf: number | null;
  commissionPct: readonly [number, number];
  sharePct: number;
}

// -- The stamps of one key ----------------------------------------------------------------------------

/** A viewing_proposed event that is a named time (payload.at, or the book_viewing tool), and the home it names. */
export function namedTime(p: unknown): { listingId: number } | null {
  const o = (p && typeof p === "object" ? p : {}) as { tool?: unknown; at?: unknown; listingId?: unknown };
  if (!(o.tool === "book_viewing" || o.at != null)) return null;
  return typeof o.listingId === "number" && o.listingId > 0 ? { listingId: o.listingId } : null;
}

type Stamps = Partial<Record<Road, Date>>;
const earliest = (a: Date | undefined, b: Date | null | undefined): Date | undefined => (b && (!a || b.getTime() < a.getTime()) ? b : a);

/** What one tenant x home reached, with the raw stamps and the reach time of each stage. */
export interface KeyFacts {
  task: TaskFact;
  /** Index into ROAD of the furthest stage reached. */
  reached: number;
  raw: Stamps;
  /** Reach time of each stage from picked to `reached`: the raw stamp, else the next later stamp known. */
  eff: (Date | null)[];
}

export function keyFacts(i: Pick<LadderInput, "tasks" | "requests" | "slots" | "visits" | "deals">): Map<string, KeyFacts> {
  const task = new Map(i.tasks.map((t) => [t.taskId, t]));
  const raw = new Map<string, Stamps>();
  const reach = new Map<string, number>();
  const at = (taskId: string | null, listingId: number, stage: Road, when: Date | null | undefined) => {
    if (!taskId || !task.has(taskId) || !(listingId > 0)) return;
    const key = dealKey({ taskId, listingId });
    const s = raw.get(key) ?? {};
    s[stage] = earliest(s[stage], when);
    raw.set(key, s);
    reach.set(key, Math.max(reach.get(key) ?? 0, ROAD.indexOf(stage)));
  };
  for (const r of i.requests) {
    // Any request means a broker was asked, so the tenant picked; the stamp is the consent when there is one.
    at(r.taskId, r.listingId, "picked", r.consentAt);
    if (r.status === "AVAILABLE" && r.respondedAt) at(r.taskId, r.listingId, "free", r.respondedAt);
  }
  for (const s of i.slots) {
    const n = namedTime(s.payload);
    if (n) at(s.taskId, n.listingId, "time", s.createdAt);
  }
  for (const v of i.visits) at(v.taskId, v.listingId, "booked", v.createdAt);
  for (const d of i.deals) {
    at(d.taskId, d.listingId, "booked", d.createdAt);
    if (d.status === "VIEWED" || d.status === "SIGNED" || d.status === "PAID") at(d.taskId, d.listingId, "viewed", d.visit?.occurredAt ?? d.visit?.scheduledFor ?? d.updatedAt);
    if (d.status === "SIGNED" || d.status === "PAID") at(d.taskId, d.listingId, "moved", d.signedAt ?? d.updatedAt);
  }
  const out = new Map<string, KeyFacts>();
  const first = ROAD.indexOf("picked");
  for (const [key, stamps] of raw) {
    const t = task.get(key.slice(0, key.lastIndexOf(":")));
    if (!t) continue;
    const reached = Math.max(reach.get(key) ?? 0, first);
    const eff: (Date | null)[] = [];
    for (let k = first; k <= reached; k++) {
      let e: Date | undefined;
      for (let j = k; j <= reached; j++) e = earliest(e, stamps[ROAD[j]!]);
      eff[k] = e ?? null;
    }
    out.set(key, { task: t, reached, raw: stamps, eff });
  }
  return out;
}

// -- A window ---------------------------------------------------------------------------------------------

export interface StageStat {
  stage: Stage;
  n: number;
  /**
   * Share of the stage before that got here; null for calls and people, and when the stage before has none.
   * Picked is the one exception to "one unit": a person picks several homes, so its conversion is the share of
   * PEOPLE who picked any (`persons` / people) and `n` counts the tenant x home pairs.
   */
  conv: number | null;
  /** Picked only: distinct people who picked at least one home. */
  persons?: number;
  /** Median wait from the stage before, over keys with both stamps known (people -> picked: from the first message). */
  medianWaitMs: number | null;
}

export interface WindowLadder {
  days: number;
  stages: StageStat[];
  calls: { gsm: number; whatsapp: number };
}

export const median = (xs: readonly number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

export const isGsm = (source: string | null | undefined): boolean => /^gsm$/i.test((source ?? "").trim());

export function windowLadder(i: Pick<LadderInput, "now" | "tasks" | "calls">, facts: Map<string, KeyFacts>, days: number): WindowLadder {
  const to = i.now;
  const from = to - days * DAY;
  const inside = (d: Date | null | undefined) => !!d && d.getTime() >= from && d.getTime() <= to;
  const people = new Set(i.tasks.filter((t) => t.lastAt.getTime() >= from && t.firstAt.getTime() <= to).map((t) => t.personKey));
  const callers = new Map<string, boolean>();
  for (const c of i.calls) if (inside(c.at) && !callers.has(c.taskId)) callers.set(c.taskId, isGsm(c.source));
  const calls = { gsm: [...callers.values()].filter(Boolean).length, whatsapp: [...callers.values()].filter((g) => !g).length };

  const n: Record<Road, number> = { people: people.size, picked: 0, free: 0, time: 0, booked: 0, viewed: 0, moved: 0 };
  const pickers = new Set<string>();
  const waits: Record<Road, number[]> = { people: [], picked: [], free: [], time: [], booked: [], viewed: [], moved: [] };
  for (const f of facts.values()) {
    for (let k = ROAD.indexOf("picked"); k <= f.reached; k++) {
      const stage = ROAD[k]!;
      if (!inside(f.eff[k])) continue;
      n[stage]++;
      if (stage === "picked") pickers.add(f.task.personKey);
      const prev = ROAD[k - 1]!;
      const a = prev === "people" ? f.task.firstAt : f.raw[prev];
      const b = f.raw[stage];
      if (a && b && b.getTime() >= a.getTime()) waits[stage].push(b.getTime() - a.getTime());
    }
  }
  const stages: StageStat[] = [
    { stage: "calls", n: calls.gsm + calls.whatsapp, conv: null, medianWaitMs: null },
    ...ROAD.map((stage, idx): StageStat => {
      const prev = idx === 0 ? null : n[ROAD[idx - 1]!];
      if (stage === "picked") return { stage, n: n.picked, persons: pickers.size, conv: n.people ? pickers.size / n.people : null, medianWaitMs: median(waits.picked) };
      return { stage, n: n[stage], conv: prev ? n[stage] / prev : null, medianWaitMs: median(waits[stage]) };
    }),
  ];
  return { days, stages, calls };
}

export const stat = (w: WindowLadder, s: Stage): StageStat => w.stages.find((x) => x.stage === s)!;

// -- The worst stage and its action ----------------------------------------------------------------------

export type ActKey = "picked" | "free" | "time" | "booked" | "viewed" | "moved";
/** One sentence per stage (English: it goes to a phone; the page words it from the dictionary under the same key). */
export const ACT_TEXT: Record<ActKey, string> = {
  picked: "People write but pick no home - stock or price mismatch: widen the stock.",
  free: "Brokers silent - the line asks the next broker.",
  time: "Brokers say yes but no time is named - offer the times in the same message.",
  booked: "Brokers said yes but nothing booked - booking rule.",
  viewed: "Viewings booked but not held - confirm with the tenant and the broker the day before.",
  moved: "Viewed but nobody moved in - ask the tenant what stopped them and chase the broker.",
};

/**
 * The stage with the lowest conversion among those whose previous stage has MIN_PREV keys; a tie goes to the
 * earlier stage (a stuck stage holds the ones under it). Null when none is judged or the worst is still fine.
 */
export function worstStage(w: WindowLadder): { stage: ActKey; conv: number } | null {
  let worst: { stage: ActKey; conv: number } | null = null;
  for (let k = 1; k < ROAD.length; k++) {
    const cur = stat(w, ROAD[k]!);
    const prev = stat(w, ROAD[k - 1]!);
    if (prev.n < MIN_PREV || cur.conv == null) continue;
    if (!worst || cur.conv < worst.conv) worst = { stage: ROAD[k] as ActKey, conv: cur.conv };
  }
  return worst && worst.conv < ACT_BELOW ? worst : null;
}

// -- The math -------------------------------------------------------------------------------------------

export interface Lever {
  stage: (typeof TO_BOOKED)[number];
  /** Booked a week gained by +10 percentage points on this stage's conversion. */
  gainPerWeek: number;
}

export interface LadderMath {
  /** People a week: the last 7 days. */
  peoplePerWeek: number;
  /** The conversions it multiplies (30 days, steadier); null = no data. `picked` is the share of people who picked any home. */
  convs: Record<(typeof TO_BOOKED)[number], number | null>;
  /** peoplePerWeek x the four conversions. */
  expectedBookedPerWeek: number;
  /** Homes a person who picks, picks (30 days): the fixed factor between people who picked and homes picked. */
  homesPerPicker: number;
  levers: Lever[];
  /** The stage whose +10 points gains the most booked a week; null when nothing would move. */
  bestLever: Lever | null;
  free: { booked30: number; threshold: number; progress: number; reached: boolean };
  /** After the threshold: booked a week (30 d) x viewed -> moved in x Mkan's share of a deal at the typical rent, per month. */
  revenue: { bookedPerWeek: number; viewedToMoved: number | null; typicalRentRwf: number | null; sharePerDealRwf: number | null; monthlyRwf: number | null };
}

export function ladderMath(w7: WindowLadder, w30: WindowLadder, i: Pick<LadderInput, "freeUntil" | "typicalRentRwf" | "commissionPct" | "sharePct">): LadderMath {
  const peoplePerWeek = stat(w7, "people").n;
  const convs: LadderMath["convs"] = { picked: stat(w30, "picked").conv, free: stat(w30, "free").conv, time: stat(w30, "time").conv, booked: stat(w30, "booked").conv };
  const pk = stat(w30, "picked");
  const homesPerPicker = pk.persons ? pk.n / pk.persons : 1;
  const product = (c: LadderMath["convs"]) => peoplePerWeek * (c.picked ?? 0) * homesPerPicker * (c.free ?? 0) * (c.time ?? 0) * (c.booked ?? 0);
  const expectedBookedPerWeek = product(convs);
  const levers: Lever[] = TO_BOOKED.map((stage) => {
    const c = convs[stage] ?? 0;
    const lifted = Math.min(1, c + LEVER_PP);
    return { stage, gainPerWeek: product({ ...convs, [stage]: lifted }) - expectedBookedPerWeek };
  }).sort((a, b) => b.gainPerWeek - a.gainPerWeek);
  const best = levers[0];
  const threshold = i.freeUntil && i.freeUntil > 0 ? i.freeUntil : FREE_UNTIL_DEFAULT;
  const booked30 = stat(w30, "booked").n;
  const bookedPerWeek = (booked30 * 7) / 30;
  const viewedToMoved = stat(w30, "viewed").n > 0 ? stat(w30, "moved").n / stat(w30, "viewed").n : null;
  // One formula for a deal's share, shared with the path card (path.ts): rent x the usual commission x Mkan's share.
  const sharePerDealRwf = pathToMoney({ breakEvenRwf: 0, paidShares: [], typicalRentRwf: i.typicalRentRwf, commissionPct: i.commissionPct, sharePct: i.sharePct, paidThisMonth: 0 }).sharePerDealRwf;
  return {
    peoplePerWeek,
    convs,
    expectedBookedPerWeek,
    homesPerPicker,
    levers,
    bestLever: best && best.gainPerWeek > 1e-9 ? best : null,
    free: { booked30, threshold, progress: Math.min(1, booked30 / threshold), reached: booked30 >= threshold },
    revenue: {
      bookedPerWeek,
      viewedToMoved,
      typicalRentRwf: i.typicalRentRwf,
      sharePerDealRwf,
      monthlyRwf: viewedToMoved != null && sharePerDealRwf != null ? Math.round(bookedPerWeek * (52 / 12) * viewedToMoved * sharePerDealRwf) : null,
    },
  };
}

// -- The whole ladder -------------------------------------------------------------------------------------

export interface Ladder {
  w7: WindowLadder;
  w30: WindowLadder;
  math: LadderMath;
  /** The worst stage of the last 7 days (null when none is judged or none is under ACT_BELOW). */
  worst: { stage: ActKey; conv: number } | null;
}

export function buildLadder(i: LadderInput): Ladder {
  const facts = keyFacts(i);
  const w7 = windowLadder(i, facts, 7);
  const w30 = windowLadder(i, facts, 30);
  return { w7, w30, math: ladderMath(w7, w30, i), worst: worstStage(w7) };
}

// -- Words, shared by the Sunday numbers and the daily line -----------------------------------------------------

export const waitText = (ms: number | null): string => (ms == null ? "" : ms < HOUR ? `${Math.max(1, Math.round(ms / 60_000))} min` : ms < 48 * HOUR ? `${Math.round(ms / HOUR)} h` : `${Math.round(ms / DAY)} d`);

/** A line for a phone: the same shape as loop-numbers-pure's NumberLine. */
export interface LadderLine {
  key: string;
  text: string;
  meaning: string;
  action: string | null;
}

const LABEL: Record<Road, { label: string; meaning: string }> = {
  people: { label: "Real people", meaning: "People who wrote to Mkan this week, web or WhatsApp - not the team, not your contacts." },
  picked: { label: "Picked a home", meaning: "People who picked a home and said yes to asking about it; the homes are counted once per tenant and home." },
  free: { label: "Broker said free", meaning: "Homes a broker said are free - once per tenant and home, however many brokers were asked." },
  time: { label: "Time named", meaning: "Tenant and home with a viewing time named on WhatsApp." },
  booked: { label: "Viewing booked", meaning: "Tenant and home with a booked viewing." },
  viewed: { label: "Viewed", meaning: "Booked viewings that took place." },
  moved: { label: "Moved in", meaning: "Leases signed or paid." },
};

/** The ladder's lines for the last 7 days. The worst stage carries the action; no other ladder line does. */
export function ladderLines(l: Ladder | null): LadderLine[] {
  if (!l) return [{ key: "ladder", text: "The ladder is not ready", meaning: "The numbers could not be read just now.", action: null }];
  const w = l.w7;
  const lines: LadderLine[] = [];
  const rows: LadderLine[] = [];
  for (const stage of ROAD) {
    const s = stat(w, stage);
    const meta = LABEL[stage];
    if (stage === "people") {
      rows.push({ key: "tenants", text: `${meta.label} this week: ${s.n}`, meaning: meta.meaning, action: null });
      continue;
    }
    const prev = stat(w, ROAD[ROAD.indexOf(stage) - 1]!);
    const wait = waitText(s.medianWaitMs);
    rows.push({
      key: `ladder-${stage}`,
      text: prev.n === 0 ? `${meta.label}: no data yet` : stage === "picked" ? `${meta.label}: ${s.persons ?? 0} of ${prev.n} people (${Math.round((s.conv ?? 0) * 100)}%) · ${s.n} homes${wait ? ` · median ${wait}` : ""}` : `${meta.label}: ${s.n} of ${prev.n} (${Math.round((s.conv ?? 0) * 100)}%)${wait ? ` · median ${wait}` : ""}`,
      meaning: meta.meaning,
      action: l.worst?.stage === stage ? ACT_TEXT[l.worst.stage] : null,
    });
  }
  lines.push(rows[0]!);
  if (w.calls.gsm + w.calls.whatsapp > 0) {
    lines.push({ key: "calls", text: `Calls that became a chat: ${w.calls.gsm + w.calls.whatsapp} (phone ${w.calls.gsm} · WhatsApp ${w.calls.whatsapp})`, meaning: "People who rang the line and were answered in writing.", action: null });
  }
  lines.push(...rows.slice(1));
  const m = l.math;
  lines.push({
    key: "free-goal",
    text: `Viewings booked ${m.free.booked30} · moved in ${stat(l.w30, "moved").n} · free until ${m.free.threshold} (${m.free.booked30}/${m.free.threshold})`,
    meaning: m.free.reached ? "The free viewings are used up: the share now applies." : "Last 30 days. The line stays free until the viewings booked reach the threshold.",
    action: null,
  });
  return lines;
}
