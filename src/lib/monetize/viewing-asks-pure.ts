/**
 * Every live viewing ask and its next step (admin, /monetize). A tenant's time lives in four places —
 * the chat's picks, the line's `viewing-ask:` row, the broker's `viewing-time:` list and a one-tap
 * decision — so one tenant and home is ONE row here: the newest time wins, the wait counts from the
 * first. Team chats and deleted chats are counted apart, never as something to decide.
 * Pure: viewing-asks.ts loads, this file merges.
 */
import { phrasePassed, phrasePickTime, phraseTaken, type FollowUpLang } from "./viewing-followup";

export type AskSource = "pick" | "tenant-ask" | "broker-time" | "decision" | "broker-yes";

export interface AskSignal {
  source: AskSource;
  taskId: string;
  listingId: number;
  /** When this was said or written (ISO). */
  heardAt: string;
  /** The viewing time on the table (ISO), when this signal carries one. */
  time: string | null;
  /** Who put that time there: the tenant named it, or it was offered to them. */
  by?: "tenant" | "offer";
  /** broker-time: the broker countered and the tenant has it. */
  withTenant?: boolean;
}

export interface AskChat {
  /** One person across their chats (profile id); null when the chat is gone. */
  person: string | null;
  real: boolean;
  phone: string | null;
  lang: FollowUpLang;
  stopped: boolean;
}

export interface AskHome {
  taskId: string;
  listingId: number;
  /** The newest broker answer for this chat and home. */
  broker: "AVAILABLE" | "RENTED" | "NO_REPLY" | "PENDING" | null;
  booked: boolean;
}

/** Where a yes or an ask stopped on its way to a booked viewing. */
export type AskStop = "noTime" | "tenantSilent" | "brokerUnconfirmed" | "undecided" | "timePassed" | "held" | "homeTaken";

export type AskNext = "yourYes" | "newTime" | "homeTaken" | "tenantAnswer" | "brokerTime" | "brokerSilent" | "freeCheck" | "pickTime";

export interface AskRow {
  key: string;
  listingId: number;
  /** The newest chat of the merged ones. */
  taskId: string;
  next: AskNext;
  stop: AskStop;
  time: string | null;
  timeBy: "tenant" | "offer" | null;
  passed: boolean;
  since: string;
  days: number;
  phone: string | null;
  /** Distinct times asked, folded into this one row, over `chats` chats. */
  merged: number;
  chats: number;
  /** The next message to the tenant, for a person to send: where the move is theirs (time passed, no time yet, home taken) and they may be written to. */
  followUp: string | null;
}

export interface NotReal {
  why: "team" | "gone";
  asks: number;
  /** "K6619 ×4" */
  homes: string[];
}

export interface AskBoard {
  open: AskRow[];
  notReal: NotReal[];
}

const DAY = 86_400_000;
export const ASK_WINDOW_MS = 14 * DAY;

const newest = <T extends { heardAt: string }>(list: T[]): T | undefined => list.reduce<T | undefined>((a, b) => (!a || Date.parse(b.heardAt) >= Date.parse(a.heardAt) ? b : a), undefined);

/** Waiting on a broker, on Abdout or on the tenant's reply to the broker's time: nothing to send them. */
function draftFor(next: AskNext, lang: FollowUpLang, ref: string, time: string | null): string | null {
  if (next === "newTime") return phrasePassed(lang, ref, new Date(time!));
  if (next === "pickTime") return phrasePickTime(lang, ref);
  if (next === "homeTaken") return phraseTaken(lang, ref);
  return null;
}

/** One message the line queued about a home and a time: a time ask to its broker (`to` null) or a deal sheet to a tenant (their digits). */
export interface LineSend {
  listingId: number;
  to: string | null;
  at: string;
  sent: boolean;
}

/** A queued message goes stale unsent after this long (outbox-pure STALE_HOURS): the window in which an ask's sends fall. */
const SEND_WINDOW_MS = 18 * 3_600_000;

/** Messages about this ask were queued and not one of them left. */
function neverLeft(sends: LineSend[], listingId: number, to: string | null, from: number, until: number): boolean {
  const mine = sends.filter((m) => m.listingId === listingId && m.to === to && Date.parse(m.at) >= from && Date.parse(m.at) <= until);
  return mine.length > 0 && !mine.some((m) => m.sent);
}

export function buildAskBoard(signals: AskSignal[], chats: ReadonlyMap<string, AskChat>, homes: AskHome[], now = new Date(), sends: LineSend[] = []): AskBoard {
  const groups = new Map<string, AskSignal[]>();
  for (const s of signals) {
    const person = chats.get(s.taskId)?.person ?? s.taskId;
    const key = `${person}:${s.listingId}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const open: AskRow[] = [];
  const left = { team: new Map<number, number>(), gone: new Map<number, number>() };
  for (const [key, list] of groups) {
    const listingId = list[0]!.listingId;
    const latest = newest(list)!;
    const chat = chats.get(latest.taskId);
    const taskIds = new Set(list.map((s) => s.taskId));
    const facts = homes.filter((h) => h.listingId === listingId && taskIds.has(h.taskId));
    if (facts.some((h) => h.booked)) continue;
    if (!chat || !chat.real) {
      const bucket = left[chat ? "team" : "gone"];
      bucket.set(listingId, (bucket.get(listingId) ?? 0) + 1);
      continue;
    }
    // The tenant's own word outranks a time offered to them; within each, the newest wins.
    const timed = list.filter((s) => s.time);
    const named = newest(timed.filter((s) => s.by === "tenant"));
    const offered = newest(timed.filter((s) => s.by !== "tenant"));
    const countered = offered?.withTenant && (!named || Date.parse(offered.heardAt) > Date.parse(named.heardAt));
    const pick = countered ? offered : (named ?? offered);
    const time = pick?.time ?? null;
    const passed = !!time && Date.parse(time) <= now.getTime();
    const broker = facts.find((h) => h.taskId === latest.taskId)?.broker ?? facts.find((h) => h.broker)?.broker ?? null;
    let next: AskNext;
    if (broker === "RENTED") next = "homeTaken";
    // Only a time the tenant named (or a broker's counter) "passed": a time the line merely offered was never
    // theirs, so they still owe a time, not a new one.
    else if (passed && (countered || pick?.by === "tenant")) next = "newTime";
    else if (list.some((s) => s.source === "decision")) next = "yourYes";
    else if (countered || pick?.by === "offer" || !time) next = countered && !passed ? "tenantAnswer" : "pickTime";
    else if (broker === "AVAILABLE" || list.some((s) => s.source === "broker-time")) next = "brokerTime";
    else if (broker === "NO_REPLY") next = "brokerSilent";
    else next = "freeCheck";
    const since = list.reduce((a, s) => (Date.parse(s.heardAt) < Date.parse(a) ? s.heardAt : a), latest.heardAt);
    if (now.getTime() - Date.parse(latest.heardAt) > ASK_WINDOW_MS) continue;
    // A tenant's time whose asks to the broker never left, or no time and a sheet that never reached them.
    const heard = list.filter((s) => s.time && s.by === "tenant").map((s) => Date.parse(s.heardAt));
    const unasked = heard.length > 0 && neverLeft(sends, listingId, null, Math.min(...heard) - 60_000, Math.max(...heard) + SEND_WINDOW_MS);
    const unsheeted = !!chat.phone && neverLeft(sends, listingId, chat.phone.replace(/\D/g, ""), 0, now.getTime());
    let stop: AskStop;
    if (broker === "RENTED") stop = "homeTaken";
    else if (list.some((s) => s.source === "decision") && !passed) stop = "undecided";
    else if ((pick?.by === "tenant" && !countered && unasked) || (!time && unsheeted)) stop = "held";
    else if (!time) stop = "noTime";
    else if (countered || pick?.by !== "tenant") stop = "tenantSilent";
    else stop = passed ? "timePassed" : "brokerUnconfirmed";
    open.push({
      key,
      listingId,
      taskId: latest.taskId,
      next,
      stop,
      time,
      timeBy: time ? (pick!.by ?? "offer") : null,
      passed,
      since,
      days: Math.max(0, Math.floor((now.getTime() - Date.parse(since)) / DAY)),
      phone: chat.phone,
      merged: new Set(timed.map((s) => `${s.taskId}:${Date.parse(s.time!)}`)).size,
      chats: taskIds.size,
      followUp: chat.phone && !chat.stopped ? draftFor(next, chat.lang, `K${listingId}`, time) : null,
    });
  }
  // Coming times first, the soonest on top; then the ones whose time passed or was never set, the longest wait on top.
  const coming = (r: AskRow) => !!r.time && !r.passed;
  open.sort((a, b) => Number(coming(b)) - Number(coming(a)) || (coming(a) && coming(b) ? Date.parse(a.time!) - Date.parse(b.time!) : Date.parse(a.since) - Date.parse(b.since)));
  const notReal = (["team", "gone"] as const)
    .filter((why) => left[why].size > 0)
    .map((why) => ({
      why,
      asks: [...left[why].values()].reduce((a, b) => a + b, 0),
      homes: [...left[why]].sort(([a], [b]) => a - b).map(([id, n]) => (n > 1 ? `K${id} ×${n}` : `K${id}`)),
    }));
  return { open, notReal };
}
