/**
 * Care for brokers (Track E, owner requirement 2026-12-09): cause no disturbance, don't annoy them, give them value.
 *
 * Evidence from prod, 7 days: 38 brokers got 107 asks (max 12 for one broker), and 92 broker messages expired unsent
 * ("stale: queued over 18 h"), which then counted as broker silence although the broker was never asked. These are the
 * rules, each a pure function so a test can run a simulated week per broker:
 *
 *  1. Batch per broker: several clients on the same broker's homes are ONE message, never one per tenant.
 *  2. Caps: at most 2 messages a broker a day; at most 1 follow-up per home, only after 6 working hours; never chase after
 *     their "taken" or "no"; after 2 unanswered asks in 7 days the broker rests 7 days (their homes rank lower meanwhile).
 *  3. Hours: 08:00 to 19:00 Kigali, Monday to Saturday; nothing on Sunday unless they wrote first that day. An ask outside
 *     the hours waits for the next opening; it does not expire (see `sendAt`, and the outbox change it needs).
 *  4. Value first: an ask names a real client with what they need and says the visit is free for them; thanks on a
 *     booking; at most once a month, how many clients their homes brought.
 *  5. Opt-out respected, in five languages; "taken / rented" closes that home at once.
 *  6. Plain WhatsApp text: no link, no form.
 *
 * This file decides and words; sending stays in broker.ts / wa-outbox.ts (see the "wiring" notes in ISSUE.md).
 */
import { isOptOut, kigaliDay, kigaliHour, startOfKigaliDay } from "../../../scripts/wa/outbox-pure";
import { parseBrokerReply } from "./broker-reply";
import { pickPhrase } from "./broker-message";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const KIGALI_OFFSET_MS = 2 * HOUR;

export const OPEN_HOUR = 8;
export const CLOSE_HOUR = 19;
export const MAX_PER_DAY = 2;
export const FOLLOW_UP_AFTER_WORKING_HOURS = 6;
export const MAX_FOLLOW_UPS_PER_HOME = 1;
export const REST_AFTER_UNANSWERED = 2;
export const REST_WINDOW_DAYS = 7;
export const REST_DAYS = 7;
export const DIGEST_EVERY_DAYS = 30;
/** A broker's first waiting ask rides a little: asks that land in the next two hours fold into the same message. */
export const SETTLE_MS = 2 * HOUR;
/** How much a rested broker's homes lose in the rank (read it in the ranker; this module never edits rank.ts). */
export const REST_RANK_PENALTY = 30;

// ── hours ─────────────────────────────────────────────────────────────────────────────────────

/** 0 = Sunday … 6 = Saturday, in Kigali. */
export const kigaliWeekday = (d: Date): number => new Date(d.getTime() + KIGALI_OFFSET_MS).getUTCDay();

/** Is this instant inside a broker's day: 08:00 to 19:00 Kigali, Monday to Saturday (Sunday only if they wrote first today)? */
export function inBrokerHours(now: Date, wroteToday = false): boolean {
  const h = kigaliHour(now);
  if (h < OPEN_HOUR || h >= CLOSE_HOUR) return false;
  return kigaliWeekday(now) !== 0 || wroteToday;
}

/** The first instant at or after `now` when a message may go: now, else the next 08:00 (Monday's after a Sunday). */
export function nextSendAt(now: Date, wroteToday = false): Date {
  if (inBrokerHours(now, wroteToday)) return now;
  let day = startOfKigaliDay(now).getTime();
  const h = kigaliHour(now);
  // Before today's opening: today at 08:00 (a Sunday waits for Monday); after the close: tomorrow.
  if (h >= CLOSE_HOUR || (h >= OPEN_HOUR && kigaliWeekday(now) === 0)) day += DAY;
  for (let i = 0; i < 3; i++) {
    const at = new Date(day + OPEN_HOUR * HOUR);
    if (kigaliWeekday(at) !== 0 && at.getTime() >= now.getTime()) return at;
    day += DAY;
  }
  return new Date(day + OPEN_HOUR * HOUR);
}

/** Working hours (Mon to Sat, 08:00 to 19:00 Kigali) between two instants: "after at least 6 h of their working day". */
export function workingHoursBetween(from: Date, to: Date): number {
  if (to <= from) return 0;
  let total = 0;
  let day = startOfKigaliDay(from).getTime();
  while (day < to.getTime()) {
    if (kigaliWeekday(new Date(day + 12 * HOUR)) !== 0) {
      const open = Math.max(day + OPEN_HOUR * HOUR, from.getTime());
      const close = Math.min(day + CLOSE_HOUR * HOUR, to.getTime());
      if (close > open) total += close - open;
    }
    day += DAY;
  }
  return total / HOUR;
}

// ── what a broker has been sent and has said ──────────────────────────────────────────────────

export type SentKind = "ask" | "follow-up" | "thanks" | "digest" | "info";

export interface BrokerSent {
  at: Date;
  kind: SentKind;
  /** The homes it was about. */
  homes: number[];
}

export interface BrokerSaid {
  at: Date;
  /** What they said about a home: free, taken (gone), no, or any other reply. */
  kind: "free" | "taken" | "no" | "other";
  homeId?: number;
  /** The text, for the opt-out read. */
  text?: string;
}

export interface BrokerHistory {
  sent: BrokerSent[];
  said: BrokerSaid[];
  /** The last monthly digest, if one went. */
  lastDigestAt?: Date | null;
  /** On the STOP list (wa-state `broker-optout` / the outbox's opted-out set). */
  optedOut?: boolean;
}

/** Their words as an opt-out: stop, don't send, not interested, in en / rw / fr / sw / ar. Reuses the outbox's reader and adds the rest. */
const OPT_OUT_MORE =
  /\bnot interested\b|\bno (?:more|thanks)\b.*\b(?:messages?|asks?|requests?)\b|\bdon['’]?t (?:send|ask|bother)\b|\bnta (?:nshaka|bikeneye)\b|\bntibinkeneye\b|\bmureke\b|\bnta mpamvu yo kunyandikira\b|\bpas int[ée]ress[ée]e?(?!\p{L})|\bne (?:m['’]envoyez|m['’]écrivez|me contactez) plus\b|\bnon merci(?!\p{L})|\bsipendezwi\b|\bsitaki\b|\businitumie\b|\bniache\b|\bacha kunitumia\b|\bhaihitajiki\b|لا أريد|لا تراسلني|لا ترسل|غير مهتم|توقف عن|مو مهتم|ما أبغى|ما ابغى/iu;

export const readsOptOut = (text: string | null | undefined): boolean => isOptOut(text) || (!!text && text.length <= 200 && OPT_OUT_MORE.test(text));

/** What a broker's reply says about a home: free, taken, no, or other. Reuses the broker reader. */
export function readBrokerSaid(text: string, at: Date, homeId?: number): BrokerSaid {
  const r = parseBrokerReply(text);
  const plainYes = /^\s*(?:free|still free|available|still available|ok|okay|sawa|yego|oui|libre|disponible|ndiyo|ipo|iracyahari|نعم|متاح)[\s.!]*$/iu.test(text);
  const plainNo = /^\s*(?:no|nope|nta|non|hapana|لا)(?![\p{L}])/iu.test(text) && !r.yes;
  const kind: BrokerSaid["kind"] = plainNo && text.trim().length <= 12 ? "no" : r.gone ? "taken" : plainNo ? "no" : r.yes || plainYes ? "free" : "other";
  return { at, kind, homeId, text };
}

/** Did they write to us today (Kigali day)? Then a Sunday message may answer them. */
export const wroteToday = (h: BrokerHistory, now: Date): boolean => h.said.some((s) => kigaliDay(s.at) === kigaliDay(now));

/** A home they closed ("taken", "rented", "no"): never asked about again, never chased. */
export const homeClosed = (h: BrokerHistory, homeId: number): boolean => h.said.some((s) => s.homeId === homeId && (s.kind === "taken" || s.kind === "no"));

/** Asks sent in the last 7 days that no reply followed. */
export function unansweredAsks(h: BrokerHistory, now: Date): BrokerSent[] {
  const since = now.getTime() - REST_WINDOW_DAYS * DAY;
  return h.sent.filter((s) => (s.kind === "ask" || s.kind === "follow-up") && s.at.getTime() >= since && !h.said.some((x) => x.at > s.at));
}

/** When a broker who left 2 asks unanswered within 7 days is next asked: 7 days after the second of them. Null when not resting. */
export function restedUntil(h: BrokerHistory, now: Date): Date | null {
  // Unanswered asks, oldest first: asks after the broker's last word. (No look-back cut-off: the pair, not "now", sets the 7 days.)
  const open = h.sent
    .filter((s) => (s.kind === "ask" || s.kind === "follow-up") && !h.said.some((x) => x.at > s.at))
    .sort((x, y) => x.at.getTime() - y.at.getTime());
  for (let i = open.length - 1; i >= REST_AFTER_UNANSWERED - 1; i--) {
    const last = open[i]!;
    const first = open[i - (REST_AFTER_UNANSWERED - 1)]!;
    if (last.at.getTime() - first.at.getTime() <= REST_WINDOW_DAYS * DAY) {
      const until = new Date(last.at.getTime() + REST_DAYS * DAY);
      return until > now ? until : null;
    }
  }
  return null;
}

/** The rank penalty for this broker's homes while they rest (the ranker reads it; nothing here edits rank.ts). */
export const restRankPenalty = (h: BrokerHistory, now: Date): number => (restedUntil(h, now) ? REST_RANK_PENALTY : 0);

// ── may we write now? ─────────────────────────────────────────────────────────────────────────

export interface AskTarget {
  homeId: number;
  /** A follow-up on a home already asked about (true), or a first ask (false). */
  followUp?: boolean;
}

export type SendVerdict =
  | { ok: true }
  | { ok: false; reason: "opted-out" | "closed-home" | "rest" | "day-cap" | "hours" | "follow-up-used" | "follow-up-too-soon" | "answered" | "settling"; until?: Date };

/** The caps, in one place. Sends nothing; the caller queues for `until` (never expires a message because it waited). */
export function mayAsk(h: BrokerHistory, target: AskTarget, now: Date): SendVerdict {
  if (h.optedOut || h.said.some((s) => readsOptOut(s.text))) return { ok: false, reason: "opted-out" };
  if (homeClosed(h, target.homeId)) return { ok: false, reason: "closed-home" };
  const rest = restedUntil(h, now);
  if (rest) return { ok: false, reason: "rest", until: nextSendAt(rest) };
  const today = h.sent.filter((s) => kigaliDay(s.at) === kigaliDay(now)).length;
  if (today >= MAX_PER_DAY) return { ok: false, reason: "day-cap", until: nextSendAt(new Date(startOfKigaliDay(now).getTime() + DAY + OPEN_HOUR * HOUR)) };
  if (target.followUp) {
    const asks = h.sent.filter((s) => s.homes.includes(target.homeId) && (s.kind === "ask" || s.kind === "follow-up"));
    const lastAsk = asks[asks.length - 1];
    if (h.said.some((s) => s.homeId === target.homeId && s.kind === "free")) return { ok: false, reason: "answered" };
    if (asks.filter((s) => s.kind === "follow-up").length >= MAX_FOLLOW_UPS_PER_HOME) return { ok: false, reason: "follow-up-used" };
    if (lastAsk && workingHoursBetween(lastAsk.at, now) < FOLLOW_UP_AFTER_WORKING_HOURS) {
      // The instant their working-hours clock reaches 6 h.
      let at = lastAsk.at;
      let probe = nextSendAt(new Date(Math.max(now.getTime(), at.getTime())));
      for (let i = 0; i < 14 && workingHoursBetween(lastAsk.at, probe) < FOLLOW_UP_AFTER_WORKING_HOURS; i++) probe = nextSendAt(new Date(probe.getTime() + HOUR));
      at = probe;
      return { ok: false, reason: "follow-up-too-soon", until: at };
    }
  }
  const wrote = wroteToday(h, now);
  if (!inBrokerHours(now, wrote)) return { ok: false, reason: "hours", until: nextSendAt(now, wrote) };
  return { ok: true };
}

// ── batching ──────────────────────────────────────────────────────────────────────────────────

/** What one client needs, as far as they said it. Nothing is invented: a missing field is simply left out. */
export interface ClientNeed {
  tenantId: string;
  /** Monthly budget ceiling in RWF, only when the tenant named it. */
  budget?: number | null;
  /** "from 5 Jan", "next week": move-in as the tenant said it. */
  moveIn?: string | null;
  household?: number | null;
  /** Free-form short need: "a 2-bedroom". */
  what?: string | null;
}

export interface QueuedAsk {
  brokerKey: string;
  homeId: number;
  /** The home as the broker knows it: "the Kanombe one", with its area and rent when known. */
  home: { area?: string | null; rent?: number | null; title?: string | null };
  client: ClientNeed;
  at: Date;
  followUp?: boolean;
}

export interface BrokerBatch {
  brokerKey: string;
  homes: QueuedAsk["home"][];
  homeIds: number[];
  clients: ClientNeed[];
  followUp: boolean;
  /** The earliest the batch may go (the next opening, a cap's end). Set on the outbox row when it has such a field. */
  sendAt: Date;
}

/**
 * ONE message per broker per run: every pending ask of the broker, from however many tenants, folded together. Asks that
 * the caps hold back are not dropped: they wait for `sendAt` and ride the next message. A home the broker closed, or a
 * broker on the STOP list, yields nothing.
 */
export function planBatches(asks: readonly QueuedAsk[], histories: ReadonlyMap<string, BrokerHistory>, now: Date): { batches: BrokerBatch[]; held: { ask: QueuedAsk; verdict: SendVerdict }[] } {
  const byBroker = new Map<string, QueuedAsk[]>();
  for (const a of asks) byBroker.set(a.brokerKey, [...(byBroker.get(a.brokerKey) ?? []), a]);
  const batches: BrokerBatch[] = [];
  const held: { ask: QueuedAsk; verdict: SendVerdict }[] = [];
  for (const [brokerKey, list] of byBroker) {
    const h = histories.get(brokerKey) ?? { sent: [], said: [] };
    // Let same-morning asks fold: nothing leaves until the oldest waiting ask is SETTLE_MS old.
    const oldest = Math.min(...list.map((a) => a.at.getTime()));
    if (now.getTime() - oldest < SETTLE_MS) {
      for (const a of list) held.push({ ask: a, verdict: { ok: false, reason: "settling", until: new Date(oldest + SETTLE_MS) } });
      continue;
    }
    const ok: QueuedAsk[] = [];
    let wait: Date | undefined;
    for (const a of list) {
      const v = mayAsk(h, { homeId: a.homeId, followUp: a.followUp }, now);
      if (v.ok) ok.push(a);
      else {
        held.push({ ask: a, verdict: v });
        if (v.reason !== "opted-out" && v.reason !== "closed-home" && v.reason !== "answered" && v.until && (!wait || v.until < wait)) wait = v.until;
      }
    }
    if (!ok.length) continue;
    const homeIds = [...new Set(ok.map((a) => a.homeId))];
    const clients = [...new Map(ok.map((a) => [a.client.tenantId, a.client])).values()];
    batches.push({ brokerKey, homeIds, homes: homeIds.map((id) => ok.find((a) => a.homeId === id)!.home), clients, followUp: ok.every((a) => a.followUp), sendAt: now });
  }
  return { batches, held };
}

// ── words ─────────────────────────────────────────────────────────────────────────────────────

export type Lang3 = "EN" | "FR" | "RW";
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const k = (n: number) => (n >= 1_000_000 ? `${Number((n / 1_000_000).toFixed(1))}M` : `${Math.round(n / 1000)}k`);

/** "Kanombe and Remera": the places of the homes, each once. A home with no area is "the 200k one". */
function homesPhrase(homes: BrokerBatch["homes"], lang: Lang3): string {
  const names = homes.map((x) => x.area?.trim() || (x.rent ? `${k(x.rent)}` : x.title?.trim() || "")).filter(Boolean);
  const uniq = [...new Set(names)];
  const and = lang === "FR" ? " et " : lang === "RW" ? " na " : " and ";
  if (uniq.length <= 1) return uniq[0] ?? "";
  return `${uniq.slice(0, -1).join(", ")}${and}${uniq[uniq.length - 1]}`;
}

/** One client in a few words: "about 200k, from 5 Jan, a family of 4". Only what they said. */
export function needPhrase(c: ClientNeed, lang: Lang3): string {
  const bits: string[] = [];
  if (c.what) bits.push(c.what);
  if (c.budget) bits.push(lang === "FR" ? `jusqu'à ${k(c.budget)}` : lang === "RW" ? `kugeza ${k(c.budget)}` : `up to ${k(c.budget)}`);
  if (c.moveIn) bits.push(lang === "FR" ? `à partir du ${c.moveIn}` : lang === "RW" ? `guhera ${c.moveIn}` : `moving ${c.moveIn}`);
  if (c.household && c.household > 1) bits.push(lang === "FR" ? `famille de ${c.household}` : lang === "RW" ? `umuryango w'abantu ${c.household}` : `a family of ${c.household}`);
  return bits.join(", ");
}

const NUM_EN_LOWER = ["", "one", "two", "three", "four", "five"];

export interface BatchVoice {
  lang: Lang3;
  /** The greeting name, when the broker's ads give one. */
  name?: string | null;
  /** First message ever to this broker: say who we are, in a clause, and that "stop" stops us. */
  introduce?: boolean;
  /** Times the client can come, already worded ("tomorrow at 10"). */
  slot?: string | null;
  /** Wordings this broker already had (never the same twice). */
  previous?: readonly string[];
  seed: string;
}

/**
 * One broker to another: "Hi, I have two clients for your Kanombe and Remera houses. One has about 200k and moves
 * next week. Are they still free? They can see them tomorrow at 10, and the viewing costs them nothing." Short, plain
 * text, varied by seed. Mkan speaks as the clients' agent bringing real clients; it never speaks AS a tenant.
 */
export function batchMessage(b: BrokerBatch, v: BatchVoice): string {
  const lang = v.lang;
  const n = b.clients.length;
  const many = b.homes.length > 1;
  const where = homesPhrase(b.homes, lang);
  const needs = b.clients.map((c) => needPhrase(c, lang)).filter(Boolean);
  const hi = (lang === "FR" ? "Bonjour" : lang === "RW" ? "Muraho" : "Hi") + (v.name ? ` ${v.name}` : "");
  const slot = v.slot?.trim() || "";
  const intro = v.introduce ? (lang === "FR" ? " Je suis de Mkan, on amène des locataires aux courtiers de Kigali." : lang === "RW" ? " Ndi uwa Mkan, tuzanira abakiriya abakomisiyoneri i Kigali." : " I'm from Mkan, we bring tenants to Kigali brokers.") : "";
  const stop = v.introduce ? (lang === "FR" ? " Dites stop et je n'écris plus." : lang === "RW" ? " Mwambwire stop ntimwongere kubandikira." : " Say stop and I won't write again.") : "";
  const free = lang === "FR" ? "La visite est gratuite pour eux" : lang === "RW" ? "Gusura ni ubuntu kuri bo" : "The viewing is free for them";
  const need1 = needs.length === 1 ? needs[0]! : "";
  let text: string;
  if (lang === "FR") {
    const who = n === 1 ? "un client" : `${n} clients`;
    const opts = [
      `${hi}, j'ai ${who} pour ${many ? "vos logements" : "votre logement"}${where ? ` à ${where}` : ""}.${intro}${need1 ? ` ${cap(need1)}.` : ""} ${many ? "Sont-ils" : "Est-il"} toujours ${many ? "libres" : "libre"} ?${slot ? ` Ils peuvent venir ${slot}.` : ""} ${free}.${stop}`,
      `${hi} ! Un de vos logements${where ? ` (${where})` : ""} intéresse ${n === 1 ? "un de mes clients" : `${n} de mes clients`}.${intro}${need1 ? ` ${cap(need1)}.` : ""} Toujours libre ?${slot ? ` Visite possible ${slot}.` : ""} ${free}.${stop}`,
    ];
    text = pickPhrase(v.seed, opts);
  } else if (lang === "RW") {
    const who = n === 1 ? "umukiriya" : `abakiriya ${n}`;
    const opts = [
      `${hi}, mfite ${who} ku ${many ? "mazu yawe" : "nzu yawe"}${where ? ` ya ${where}` : ""}.${intro}${need1 ? ` ${cap(need1)}.` : ""} ${many ? "Ziracyahari" : "Iracyahari"}?${slot ? ` Bashobora kuza ${slot}.` : ""} ${free}.${stop}`,
      `${hi}! Hari ${who} ushaka kureba ${many ? "amazu yawe" : "inzu yawe"}${where ? ` ya ${where}` : ""}.${intro}${need1 ? ` ${cap(need1)}.` : ""} Iracyahari?${slot ? ` Twaza ${slot}?` : ""} ${free}.${stop}`,
    ];
    text = pickPhrase(v.seed, opts);
  } else {
    const who = n === 1 ? "a client" : `${NUM_EN_LOWER[n] ?? n} clients`;
    const houses = many ? "houses" : "house";
    // One client: "Up to 200k, moving next week." Several: "One wants up to 200k; another wants up to 150k, a family of 4."
    const tail = needs.length > 1 ? ` ${needs.map((x, i) => `${i === 0 ? "One" : "another"} wants ${x}`).join("; ")}.` : need1 ? ` ${cap(need1)}.` : "";
    const opts = [
      `${hi}, I have ${who} for your ${where ? `${where} ` : ""}${houses}.${intro}${tail} ${many ? "Are they" : "Is it"} still free?${slot ? ` They can see ${many ? "them" : "it"} ${slot}.` : ""} ${free}.${stop}`,
      `${hi}! ${cap(who)} want${n === 1 ? "s" : ""} to see your ${where ? `${where} ` : ""}${houses}.${intro}${tail} Still free?${slot ? ` Would ${slot} work?` : ""} ${free}.${stop}`,
      `${hi}, quick one: ${who} interested in your ${where ? `${where} ` : ""}${houses}.${intro}${tail} ${many ? "Any still available" : "Still available"}?${slot ? ` Could be ${slot}.` : ""} ${free}.${stop}`,
    ];
    text = pickPhrase(v.seed, opts);
  }
  // Never the wording this broker last had.
  const prev = v.previous ?? [];
  return prev.some((p) => p.trim() === text.trim()) ? text.replace(/^(Hi|Hello)\b/, "Hello").replace(/^Hello(?=,)/, "Hi again") : text;
}

/** The follow-up on one home, said like a person ("any news on the Kanombe house?"): once per home, never a template. */
export function followUpMessage(home: BrokerBatch["homes"][number], v: { lang: Lang3; name?: string | null; seed: string }): string {
  const place = home.area?.trim() || (home.rent ? `the ${k(home.rent)}` : "that") ;
  const hi = v.name ? ` ${v.name}` : "";
  if (v.lang === "FR") return pickPhrase(v.seed, [`Bonjour${hi}, des nouvelles pour la maison de ${place} ?`, `Un petit mot${hi} : la maison de ${place}, toujours libre ?`]);
  if (v.lang === "RW") return pickPhrase(v.seed, [`Muraho${hi}, hari amakuru ku nzu ya ${place}?`, `${hi ? `${hi.trim()}, ` : ""}inzu ya ${place} iracyahari?`]);
  return pickPhrase(v.seed, [`Hi${hi}, any news on the ${place} house?`, `Hey${hi}, is the ${place} one still free?`, `${hi ? `${hi.trim()}, ` : ""}just checking on the ${place} house. Still free?`]);
}

/** Thanks once a viewing is booked: brief. */
export function bookedThanks(lang: Lang3, seed: string): string {
  if (lang === "FR") return pickPhrase(seed, ["Merci, c'est noté.", "Merci beaucoup, c'est réservé."]);
  if (lang === "RW") return pickPhrase(seed, ["Murakoze, byemejwe.", "Murakoze cyane, byanditswe."]);
  return pickPhrase(seed, ["Thanks, that's booked.", "Thank you, all set.", "Thanks a lot, noted."]);
}

/** Once a month at most, and only inside their hours: how many clients their homes brought. */
export function digestDue(h: BrokerHistory, now: Date, clients: number): boolean {
  if (clients <= 0 || h.optedOut || !inBrokerHours(now, wroteToday(h, now))) return false;
  return !h.lastDigestAt || now.getTime() - h.lastDigestAt.getTime() >= DIGEST_EVERY_DAYS * DAY;
}

export function monthlyDigest(lang: Lang3, v: { homes: number; clients: number }, seed: string): string {
  const { homes, clients } = v;
  if (lang === "FR") return `Bonjour, bonne nouvelle : vos ${homes} logements sur Mkan ont intéressé ${clients} client${clients > 1 ? "s" : ""} ce mois-ci.`;
  if (lang === "RW") return `Muraho, inkuru nziza: amazu yawe ${homes} kuri Mkan yashimishije abakiriya ${clients} muri uku kwezi.`;
  return pickPhrase(seed, [`Hi, good news: your ${homes} home${homes > 1 ? "s" : ""} on Mkan got ${clients} interested client${clients > 1 ? "s" : ""} this month.`, `Hi, a quick update: ${clients} client${clients > 1 ? "s" : ""} asked about your ${homes} home${homes > 1 ? "s" : ""} on Mkan this month.`]);
}

