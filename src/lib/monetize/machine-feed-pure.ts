/**
 * What the Kun app's Sales > Mkan tabs read (kun#317, machine#122): the ladder, the next viewings and the
 * brokers who have not answered, shaped for a screen. Pure: machine-feed.ts loads, this file masks and shapes.
 * Nothing here can name a tenant: a phone is its last three digits, a name is not carried at all, and the
 * broker is a first name only.
 */
import { timingSafeEqual } from "node:crypto";

import { ACT_TEXT, ROAD, stat, waitText, type Ladder, type Stage } from "./ladder-pure";

export const FEED_VIEWS = ["funnel", "viewings", "brokers"] as const;
export type FeedView = (typeof FEED_VIEWS)[number];

const HOUR = 3_600_000;
/** The most silent asks one answer carries. */
export const MAX_SILENT = 30;
/** A silent ask older than this is a dead one: the broker is not going to answer it. */
export const SILENT_MAX_DAYS = 14;
/** Kigali is UTC+2 all year (no daylight saving). */
const KIGALI_MS = 2 * HOUR;

/** Whether a request's `Authorization` header is `Bearer <expected>`. Closed when the token is not configured. */
export function tokenOk(header: string | null, expected: string | undefined): boolean {
  const want = (expected ?? "").trim();
  if (want.length < 16) return false;
  const given = Buffer.from(header ?? "");
  const wanted = Buffer.from(`Bearer ${want}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/** "•••123": the last three digits of a phone, nothing else; "" when there are not three digits. */
export function maskPhone(phone: string | null | undefined): string {
  const d = String(phone ?? "").replace(/\D/g, "");
  return d.length >= 3 ? `•••${d.slice(-3)}` : "";
}

/** The first word of a name, 20 characters at most; "" when none. A handle's leading "@" is dropped. */
export function firstName(name: string | null | undefined): string {
  const w = String(name ?? "").trim().replace(/^@/, "").split(/\s+/)[0] ?? "";
  return w.slice(0, 20);
}

/** Kigali's wall clock as `HH:MM` for an instant. */
export function kigaliTime(at: Date): string {
  const k = new Date(at.getTime() + KIGALI_MS);
  return `${String(k.getUTCHours()).padStart(2, "0")}:${String(k.getUTCMinutes()).padStart(2, "0")}`;
}

/** The start of the Kigali day (as a UTC instant) that `now` falls in, and `plusDays` days after it. */
export function kigaliDayStart(now: Date, plusDays = 0): Date {
  const k = now.getTime() + KIGALI_MS;
  return new Date(k - (((k % 86_400_000) + 86_400_000) % 86_400_000) - KIGALI_MS + plusDays * 86_400_000);
}

// -- funnel -------------------------------------------------------------------------------------------

export interface FunnelRow {
  stage: Stage;
  count7: number;
  count30: number;
  /** Share of the stage before, last 7 days (0..1); null when there is no data. */
  conv: number | null;
  /** Median wait from the stage before, in words ("3 h"); "" when unknown. */
  medianWait: string;
}

export interface FunnelFeed {
  rows: FunnelRow[];
  /** The week's math in one line. */
  math: string;
  /** The one action for the worst stage; null when nothing is under the bar. */
  act: string | null;
}

const pct = (v: number | null): string => (v == null ? "-" : `${Math.round(v * 100)}%`);
const num = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** The ladder as rows with bars' numbers, plus the math line and the action. */
export function shapeFunnel(l: Ladder): FunnelFeed {
  const rows = ROAD.map((stage): FunnelRow => {
    const s7 = stat(l.w7, stage);
    return { stage, count7: s7.n, count30: stat(l.w30, stage).n, conv: s7.conv ?? null, medianWait: waitText(s7.medianWaitMs) };
  });
  const m = l.math;
  const c = m.convs;
  const math = `${num(m.peoplePerWeek)} people/week x picked ${pct(c.picked)} x free ${pct(c.free)} x time ${pct(c.time)} x booked ${pct(c.booked)} = ${num(m.expectedBookedPerWeek)} booked/week | free until ${m.free.booked30}/${m.free.threshold}`;
  return { rows, math, act: l.worst ? ACT_TEXT[l.worst.stage] : null };
}

// -- viewings -----------------------------------------------------------------------------------------

export interface VisitFact {
  at: Date;
  listingId: number;
  title: string;
  area: string | null;
  brokerName: string | null;
  tenantPhone: string | null;
}

export interface ViewingRow {
  day: "today" | "tomorrow";
  time: string;
  home: string;
  area: string;
  broker: string;
  /** "•••123" or "". */
  tenant: string;
}

export interface ViewingsFeed {
  rows: ViewingRow[];
}

/** The viewings of today and tomorrow (Kigali days), in time order. Anything outside the two days is dropped. */
export function shapeViewings(visits: readonly VisitFact[], now: Date): ViewingsFeed {
  const t0 = kigaliDayStart(now).getTime();
  const t1 = t0 + 86_400_000;
  const t2 = t1 + 86_400_000;
  const rows = [...visits]
    .filter((v) => v.at.getTime() >= t0 && v.at.getTime() < t2)
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map((v): ViewingRow => ({
      day: v.at.getTime() < t1 ? "today" : "tomorrow",
      time: kigaliTime(v.at),
      home: v.title || `K${v.listingId}`,
      area: v.area ?? "",
      broker: firstName(v.brokerName),
      tenant: maskPhone(v.tenantPhone),
    }));
  return { rows };
}

// -- brokers ------------------------------------------------------------------------------------------

export interface AskFact {
  listingId: number;
  title: string;
  brokerName: string | null;
  /** When the ask went out (or was agreed to go out). */
  askedAt: Date | null;
  status: "PENDING" | "AVAILABLE" | "RENTED" | "NO_REPLY";
  respondedAt: Date | null;
}

export interface SilentRow {
  home: string;
  broker: string;
  askedAt: string;
  hours: number;
}

export interface BrokersFeed {
  rows: SilentRow[];
}

/** Whether an ask is silent: unanswered, and asked at least `silentH` hours (and at most SILENT_MAX_DAYS days) ago. */
export const isSilent = (a: AskFact, now: Date, silentH: number): boolean => {
  if (!a.askedAt || a.respondedAt || (a.status !== "PENDING" && a.status !== "NO_REPLY")) return false;
  const h = (now.getTime() - a.askedAt.getTime()) / HOUR;
  return h >= silentH && h <= SILENT_MAX_DAYS * 24;
};

/** The silent asks, longest wait first, at most MAX_SILENT. */
export function shapeBrokers(asks: readonly AskFact[], now: Date, silentH: number): BrokersFeed {
  const rows = asks
    .filter((a) => isSilent(a, now, silentH))
    .map((a): SilentRow => ({ home: a.title || `K${a.listingId}`, broker: firstName(a.brokerName), askedAt: a.askedAt!.toISOString(), hours: Math.floor((now.getTime() - a.askedAt!.getTime()) / HOUR) }))
    .sort((a, b) => b.hours - a.hours)
    .slice(0, MAX_SILENT);
  return { rows };
}
