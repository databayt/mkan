/**
 * The road to the first paid deal (2026-11-30): one section on /monetize that answers "how far are we
 * from the first paid deal, 10 deals, break-even, profit — and what is the one fix now".
 *
 * Four steps, each counted for the last 7 and the last 30 days: TikTok posting health, brokers
 * answering, viewings booked, deals paid. The weakest step names its fix in one line. A ladder turns the
 * share a deal earns into deals-per-month to break even, at the median rent of our live homes and at
 * 300K and 700K (T.leanRent), so the rent mix lever is visible. A last line says how people arrive.
 *
 * Pure: the queries are road-to-deal.ts. Everything here is counts and arithmetic, so it is tested.
 */
import type { Ladder as TenantHomeLadder } from "./ladder-pure";
import { pathToMoney } from "./path";
import { TIKTOK_LINK_RE } from "@/components/agent/tiktok-link-pure";

const DAY = 86_400_000;

// ── Raw rows, as the loader selects them ────────────────────────────────────

export interface PostRow {
  status: string;
  reason: string | null;
  postedAt: Date | null;
  updatedAt: Date;
}
export interface AskRow {
  status: string;
  sentAt: Date | null;
  respondedAt: Date | null;
}
export interface DealRowLite {
  status: string;
  createdAt: Date;
  paidAt: Date | null;
}
export interface ArrivalRow {
  createdAt: Date;
  /** The first thing the person wrote (cut to a few hundred chars by the query). */
  firstText: string | null;
  refSource: string | null;
  refListingId: number | null;
}

// ── TikTok ──────────────────────────────────────────────────────────────────

/** A failure reason that says the vault Chrome lost its TikTok session. */
export const isLoggedOutReason = (reason: string | null | undefined): boolean =>
  !!reason && /logged[ -]?out|not (logged|signed)[ -]?in|log ?in|login|sign[ -]?in|session (expired|invalid)|\bqr\b/i.test(reason);

/** One line per kind of failure: the reason cut at its first colon/dash and trimmed, so "same reason, different file" groups. */
export function reasonKey(reason: string | null | undefined): string {
  const r = (reason ?? "").replace(/\s+/g, " ").trim();
  if (!r) return "unknown";
  if (isLoggedOutReason(r)) return "logged out";
  return r.split(/[:—–]|\s-\s/)[0]!.trim().slice(0, 60) || "unknown";
}

// ── The four steps, per window ──────────────────────────────────────────────

export interface WindowStats {
  days: number;
  tiktok: { posted: number; failed: number; reasons: { reason: string; n: number }[]; loggedOut: boolean };
  brokers: { asked: number; answered: number; available: number; rented: number; noReply: number; answeredRate: number | null; availableRate: number | null };
  viewings: number;
  paid: number;
  /** Tenants and brokers who got each other's number (connect.ts), and how many of them said they talked (👍 from either side). */
  connected: number;
  talked: number;
}

/** One exchange, from WaState `connected:<task>:<listing>`. */
export interface ConnectRow {
  at: Date | null;
  talked: boolean;
}

export function windowStats(
  i: { posts: readonly PostRow[]; asks: readonly AskRow[]; viewingDates: readonly Date[]; deals: readonly DealRowLite[]; connects?: readonly ConnectRow[] },
  now: number,
  days: number,
): WindowStats {
  const from = now - days * DAY;
  const inside = (d: Date | null | undefined) => !!d && d.getTime() >= from && d.getTime() <= now;
  const posted = i.posts.filter((p) => p.status === "POSTED" && inside(p.postedAt)).length;
  const failedRows = i.posts.filter((p) => p.status === "FAILED" && inside(p.updatedAt));
  const counts = new Map<string, number>();
  for (const p of failedRows) {
    const k = reasonKey(p.reason);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const reasons = [...counts].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n);
  const asks = i.asks.filter((a) => inside(a.sentAt));
  // The broker's own answer only (agent-funnel.ts): a close made by another broker's answer has no respondedAt.
  const answered = asks.filter((a) => a.respondedAt && (a.status === "AVAILABLE" || a.status === "RENTED"));
  const available = answered.filter((a) => a.status === "AVAILABLE").length;
  const met = (i.connects ?? []).filter((c) => inside(c.at));
  return {
    days,
    connected: met.length,
    talked: met.filter((c) => c.talked).length,
    tiktok: { posted, failed: failedRows.length, reasons, loggedOut: failedRows.some((p) => isLoggedOutReason(p.reason)) },
    brokers: {
      asked: asks.length,
      answered: answered.length,
      available,
      rented: answered.length - available,
      noReply: asks.filter((a) => a.status === "NO_REPLY").length,
      answeredRate: asks.length ? answered.length / asks.length : null,
      availableRate: asks.length ? available / asks.length : null,
    },
    viewings: i.viewingDates.filter((d) => inside(d)).length,
    paid: i.deals.filter((d) => d.status === "PAID" && inside(d.paidAt)).length,
  };
}

// ── The weakest step and its one fix ────────────────────────────────────────

export type StepKey = "tiktok" | "brokers" | "viewings" | "paid";
export type FixKey = "scanQr" | "postAgain" | "fanOut" | "fresherHomes" | "bookOnYes" | "askCommission" | "askTalked" | "keepGoing";

export interface Weakest {
  step: StepKey;
  fix: FixKey;
}

/** Below this share of asks answered, the brokers are silent (agent funnel, 30 d: 14 of 58). */
export const SILENT_BELOW = 0.3;

/**
 * The first broken step on the way to a paid deal, walking from the top: a step that is stuck holds
 * everything under it, so the one fix is the highest one that is broken. TikTok counts as broken only
 * when nothing was posted in the window (people also arrive by web and WhatsApp), but a logged-out
 * Chrome is always named in the alert line. `openDeals` = viewed or signed and not paid yet.
 */
export function weakestStep(w: WindowStats, openDeals = 0): Weakest {
  if (w.tiktok.posted === 0) return { step: "tiktok", fix: w.tiktok.loggedOut ? "scanQr" : "postAgain" };
  const b = w.brokers;
  // Since 12-21 the two are connected without the broker's yes: silence on "is it free?" no longer stops anyone.
  if (w.connected > 0) {
    if (w.talked === 0 && w.viewings === 0) return { step: "viewings", fix: "askTalked" };
    if (w.paid === 0) return { step: "paid", fix: openDeals > 0 ? "askCommission" : "askTalked" };
    return { step: "paid", fix: "keepGoing" };
  }
  if (b.asked > 0 && b.available === 0) {
    return { step: "brokers", fix: (b.answeredRate ?? 0) < SILENT_BELOW ? "fanOut" : "fresherHomes" };
  }
  if (b.asked === 0 && w.viewings === 0) return { step: "brokers", fix: "fanOut" };
  if (w.viewings === 0) return { step: "viewings", fix: "bookOnYes" };
  if (w.paid === 0) return { step: "paid", fix: openDeals > 0 ? "askCommission" : "bookOnYes" };
  return { step: "paid", fix: "keepGoing" };
}

// ── The ladder: first deal → 10 deals → break-even → profit ─────────────────

export interface LadderRung {
  /** Which rent this row is at. */
  rentKind: "median" | "low" | "lean";
  rentRwf: number;
  /** What one paid deal earns Mkan at that rent: rent × usual broker commission × Mkan's share. */
  shareRwf: number;
  /** Paid deals a month to cover the fixed costs. */
  dealsToBreakEven: number;
  /** Monthly profit at 10 deals; negative = still short. */
  profitAt10Rwf: number;
  /** What each deal past break-even adds. */
  profitPerExtraDealRwf: number;
}

export interface Ladder {
  fixedMonthlyRwf: number;
  paidTotal: number;
  paidGoal: number;
  /** 0 until the first deal, then up to the goal. */
  firstDone: boolean;
  tenLeft: number;
  rungs: LadderRung[];
}

export function dealLadder(i: {
  fixedMonthlyRwf: number;
  medianRentRwf: number | null;
  lowRentRwf?: number;
  leanRentRwf: number;
  commissionPct: readonly [number, number];
  sharePct: number;
  paidTotal: number;
  paidGoal?: number;
}): Ladder {
  const goal = i.paidGoal ?? 10;
  const rents: { rentKind: LadderRung["rentKind"]; rent: number | null }[] = [
    { rentKind: "median", rent: i.medianRentRwf },
    { rentKind: "low", rent: i.lowRentRwf ?? 300_000 },
    { rentKind: "lean", rent: i.leanRentRwf },
  ];
  const rungs: LadderRung[] = [];
  for (const { rentKind, rent } of rents) {
    if (rent == null || rent <= 0) continue;
    // One formula for the share, shared with the path card (path.ts): the same rounding, the same terms.
    const v = pathToMoney({ breakEvenRwf: i.fixedMonthlyRwf, paidShares: [], typicalRentRwf: rent, commissionPct: i.commissionPct, sharePct: i.sharePct, paidThisMonth: 0 });
    if (!v.sharePerDealRwf || v.dealsToBreakEven == null) continue;
    rungs.push({
      rentKind,
      rentRwf: Math.round(rent),
      shareRwf: v.sharePerDealRwf,
      dealsToBreakEven: v.dealsToBreakEven,
      profitAt10Rwf: goal * v.sharePerDealRwf - Math.round(i.fixedMonthlyRwf),
      profitPerExtraDealRwf: v.sharePerDealRwf,
    });
  }
  return {
    fixedMonthlyRwf: Math.round(i.fixedMonthlyRwf),
    paidTotal: i.paidTotal,
    paidGoal: goal,
    firstDone: i.paidTotal >= 1,
    tenLeft: Math.max(0, goal - i.paidTotal),
    rungs,
  };
}

// ── How people arrive ───────────────────────────────────────────────────────

export type Arrival = "code" | "media" | "tiktok" | "text";

/** A home code typed in words: K1234 (3 to 6 digits), or a bare two-digit code on its own line. */
const CODE_RE = /(^|[^A-Za-z0-9])K[\s-]?\d{3,6}(?!\d)/i;
const BARE_CODE_RE = /^\s*#?\d{2}\s*$/;
/** A reading of something they sent: [photo: …], [video: …], [voice note …], [file: …] (media-in-pure.ts). */
const MEDIA_RE = /^\s*\[(photo|video|voice|file|audio)\b/i;

/**
 * How one chat began. A screenshot or voice note is media even when its reading names a code (the
 * person did not know the code); a TikTok link comes before a code; a chat opened from a TikTok code
 * (refSource / refListingId, the /k page's button) came with a code.
 */
export function arrivalOf(r: { firstText: string | null; refSource: string | null; refListingId: number | null }): Arrival {
  const t = r.firstText ?? "";
  if (MEDIA_RE.test(t)) return "media";
  if (TIKTOK_LINK_RE.test(t)) return "tiktok";
  if (CODE_RE.test(t) || BARE_CODE_RE.test(t)) return "code";
  if (r.refListingId != null || r.refSource === "tiktok" || r.refSource === "k_page") return "code";
  return "text";
}

export interface ArrivalMix {
  days: number;
  chats: number;
  code: number;
  media: number;
  tiktok: number;
  text: number;
  /** Share of chats that came with a code, null with no chats. */
  codeShare: number | null;
  /** Chats started by the "call" nudge (AgentEvent kind call_nudge), 0 until that ships. */
  callChats: number;
}

export function arrivalMix(rows: readonly ArrivalRow[], now: number, days: number, callChats = 0): ArrivalMix {
  const from = now - days * DAY;
  const counts: Record<Arrival, number> = { code: 0, media: 0, tiktok: 0, text: 0 };
  let chats = 0;
  for (const r of rows) {
    if (r.createdAt.getTime() < from || r.createdAt.getTime() > now) continue;
    chats++;
    counts[arrivalOf(r)]++;
  }
  return { days, chats, ...counts, codeShare: chats ? counts.code / chats : null, callChats };
}

// ── The whole section ───────────────────────────────────────────────────────

export interface RoadToDeal {
  w7: WindowStats;
  w30: WindowStats;
  /** Deals viewed or signed and not paid: the "ask the commission" pool. */
  openDeals: number;
  weakest: Weakest;
  /** TikTok failures in the last 7 days say the session is gone. */
  tiktokLoggedOut: boolean;
  ladder: Ladder;
  arrival: ArrivalMix;
  /** The one-unit ladder (ladder-pure.ts: a tenant x a home, once per stage). Added by the loader; null when it could not be read. */
  funnel?: TenantHomeLadder | null;
}

export function buildRoadToDeal(i: {
  now: number;
  posts: readonly PostRow[];
  asks: readonly AskRow[];
  viewingDates: readonly Date[];
  deals: readonly DealRowLite[];
  connects?: readonly ConnectRow[];
  openDeals: number;
  arrivals: readonly ArrivalRow[];
  callChats: number;
  paidTotal: number;
  fixedMonthlyRwf: number;
  medianRentRwf: number | null;
  leanRentRwf: number;
  commissionPct: readonly [number, number];
  sharePct: number;
  paidGoal?: number;
}): RoadToDeal {
  const raw = { posts: i.posts, asks: i.asks, viewingDates: i.viewingDates, deals: i.deals, connects: i.connects };
  const w7 = windowStats(raw, i.now, 7);
  const w30 = windowStats(raw, i.now, 30);
  return {
    w7,
    w30,
    openDeals: i.openDeals,
    weakest: weakestStep(w7, i.openDeals),
    tiktokLoggedOut: w7.tiktok.loggedOut,
    ladder: dealLadder({
      fixedMonthlyRwf: i.fixedMonthlyRwf,
      medianRentRwf: i.medianRentRwf,
      leanRentRwf: i.leanRentRwf,
      commissionPct: i.commissionPct,
      sharePct: i.sharePct,
      paidTotal: i.paidTotal,
      paidGoal: i.paidGoal,
    }),
    arrival: arrivalMix(i.arrivals, i.now, 30, i.callChats),
  };
}
