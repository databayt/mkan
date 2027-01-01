/**
 * The viewing, agreed by the line itself (2026-11-14). Until now a tenant's "tomorrow 10am" became a
 * #mkan card: a person phoned the broker, then typed `pnpm deal:book`. Nobody did, and not one viewing
 * was ever booked. The line now asks the broker itself, reads their answer, and books:
 *
 *   tenant names a time ─► slotVerdict: can the person from Mkan be there? (their hours, their other
 *                           viewings, enough notice for the broker) — else the nearest time that works
 *                       ─► the broker is asked: "1 = yes, or send another day and time"
 *   broker says yes     ─► booked (deal.ts bookViewing): tenant, broker and Mkan's person all hear
 *   broker names a time ─► the tenant is asked; their yes books it
 *   broker says no      ─► the broker is asked when; the tenant hears we are finding a time
 *   silence             ─► one chase after CHASE_AWAKE_HOURS of daytime, then the tenant is told
 *
 * A person from Mkan still comes to every viewing (Abdout, 2026-11-14) — they are told when it is
 * booked — but no step waits for one to type. Pure: the writes are viewing-loop.ts.
 */
import { firstSendableAt, KIGALI_OFFSET_MS } from "../../../scripts/wa/outbox-pure";
import { awakeMs } from "./broker-rank";
import { KIGALI, haversineKm } from "@/lib/geo/rwanda-places";
import { zoneLabel } from "@/lib/geo/kigali-zones";
import { greetName } from "./broker-message";
import { parseBrokerReply } from "./broker-reply";
import { readViewingTime, type ConfirmLang, type MeetingSpot } from "./deal-pure";
import type { Lang } from "./language";
import { phrase } from "./phrasebook-pure";
import { MKAN_TERMS, readTermsReply } from "./intro-pure";

const HOUR_MS = 3_600_000;

/** The broker and Mkan's person both need this much notice, counted from when the broker can first be asked. */
export const MIN_LEAD_MS = 2 * HOUR_MS;
/** One person from Mkan cannot be at two homes: viewings are kept this far apart. */
export const REP_GAP_MS = 90 * 60_000;
/** A time ask is still being answered this long after it went out. */
export const VIEWING_ASK_TTL_MS = 48 * HOUR_MS;
/**
 * Daytime hours (08:00–20:00 Kigali) of silence before the one nudge (2026-11-29: was 3), the total before the home's
 * next broker is asked (2 more hours), and before a tenant with nobody left to ask is told it is still open.
 */
export const CHASE_AWAKE_HOURS = 2;
export const NEXT_BROKER_AWAKE_HOURS = 4;
export const TELL_TENANT_AWAKE_HOURS = 10;
/** A time ask goes to at most this many brokers of one home. */
export const MAX_TIME_BROKERS = 3;
/** A broker's yes older than this is re-checked by the time ask: "Still free?". */
export const STALE_YES_MS = 12 * HOUR_MS;

// ── who meets the tenant: MKAN_VIEWING_MODE (2026-12-09) ────────────────────────────────────────

/**
 * `free` (default): the broker meets the tenant alone, Mkan sends nobody and charges nothing, so Mkan's person's
 * diary (gap, days off, his own viewings) never blocks a time. `rep`: Mkan's person goes to every viewing, as before.
 * Read on every call, like MKAN_VIEWING_AUTO.
 */
export type ViewingMode = "free" | "rep";
export const viewingMode = (env: string | undefined = process.env.MKAN_VIEWING_MODE): ViewingMode => (env?.trim().toLowerCase() === "rep" ? "rep" : "free");

/** In free mode a broker's "it is free" books a tenant's time without a second ask for this long (databayt/mkan#128). */
export const FREE_YES_WINDOW_MS = 72 * HOUR_MS;
/** A broker said the home is free recently enough that the tenant's time is booked at once, without asking again. */
export const freshYes = (yesAt: Date | null | undefined, now: Date): boolean => !!yesAt && now.getTime() - yesAt.getTime() <= FREE_YES_WINDOW_MS && yesAt.getTime() <= now.getTime() + 5 * 60_000;

/** The diary checks free mode skips: no gap between viewings and no days off (hours and days still apply). */
export const FREE_SLOT_OPTS: SlotOpts = { gapMs: 0, off: new Set<string>() };

/**
 * How many free viewings Mkan gives before the owner decides to charge (MKAN_FREE_UNTIL_VIEWINGS, 20). Nothing switches by
 * itself: the line only reports it. `bookedLast30d` is the count of viewings booked in the last 30 days.
 */
export const FREE_UNTIL_VIEWINGS = 20;
export function freeThreshold(bookedLast30d: number, env: string | undefined = process.env.MKAN_FREE_UNTIL_VIEWINGS): { limit: number; booked: number; reached: boolean } {
  const n = Number(env?.trim());
  const limit = env?.trim() && Number.isFinite(n) && n >= 1 ? Math.round(n) : FREE_UNTIL_VIEWINGS;
  const booked = Math.max(0, Math.round(Number.isFinite(bookedLast30d) ? bookedLast30d : 0));
  return { limit, booked, reached: booked >= limit };
}

/**
 * A viewing the line booked in free mode, kept for the broker who was told (WaState `viewing-booked:<number>`, a list):
 * their later "another time" or "taken" is about it. Not a time ask: nothing chases it and the sweep never reads it.
 */
export type BookedMark = { taskId: string; listingId: number; tenant: string; lang: Lang; at: string; bookedAt: string; visitId: number };
export const viewingBookedKey = (phone: string) => `viewing-booked:${phone.replace(/\D/g, "")}`;
/** A booked viewing is the broker's to change until it is over (12 h after its time). */
export const BOOKED_MARK_TTL_MS = 12 * HOUR_MS;
export const liveMarks = (marks: readonly BookedMark[], now: Date): BookedMark[] => marks.filter((m) => m?.at && Date.parse(m.at) + BOOKED_MARK_TTL_MS > now.getTime());

/** The time ask waiting on one broker (WaState `viewing-time:<number>` holds a list of these). */
export type ViewingTimeAsk = {
  /** The time was asked at the pick (pick-time.ts): the broker's yes becomes one Yes / No on /monetize. */
  pick?: boolean;
  taskId: string;
  listingId: number;
  /** The tenant's number, where their side of it goes. */
  tenant: string;
  lang: Lang;
  /** The time on the table (ISO). */
  at: string;
  askedAt: string;
  /** `time`: is this time OK? · `when`: they said no and were asked for one · `tenant`: their other time is with the tenant. */
  stage: "time" | "when" | "tenant";
  chasedAt?: string;
  tenantToldAt?: string;
  /** Phone keys of the brokers this time has been put to, in order (the first is the broker whose yes started it). */
  tried?: string[];
  /** The next broker was asked at this time. */
  handedOnAt?: string;
  /** Mkan's person was sent the call card for this silent broker (2026-12-05): once per ask. */
  repCalledAt?: string;
};
export const viewingTimeKey = (phone: string) => `viewing-time:${phone.replace(/\D/g, "")}`;

// ── can Mkan's person be there? ──────────────────────────────────────────────────────────────────

export type RepHours = { start: number; end: number; days: number[] };
/** Mon–Sat 09:00–18:00 Kigali unless MKAN_VIEWING_HOURS ("9-18") / MKAN_VIEWING_DAYS ("1-6", 0 = Sunday) say otherwise. */
export function repHours(hours: string | undefined = process.env.MKAN_VIEWING_HOURS, days: string | undefined = process.env.MKAN_VIEWING_DAYS): RepHours {
  const h = hours?.match(/^\s*(\d{1,2})\s*-\s*(\d{1,2})\s*$/);
  const d = days?.match(/^\s*([0-6])\s*-\s*([0-6])\s*$/);
  const start = h ? Number(h[1]) : 9;
  const end = h ? Number(h[2]) : 18;
  const from = d ? Number(d[1]) : 1;
  const to = d ? Number(d[2]) : 6;
  const list: number[] = [];
  for (let i = from; ; i = (i + 1) % 7) {
    list.push(i);
    if (i === to || list.length === 7) break;
  }
  return start >= 0 && end <= 24 && start < end ? { start, end, days: list } : { start: 9, end: 18, days: [1, 2, 3, 4, 5, 6] };
}

export type SlotVerdict = "ok" | "past" | "soon" | "hours" | "busy" | "off";

/** Minutes kept between the rep's viewings: MKAN_VIEWING_GAP_MIN, 90 when unset or not a number (2026-11-15). */
export function repGapMs(env: string | undefined = process.env.MKAN_VIEWING_GAP_MIN): number {
  const n = Number(env?.trim());
  return env?.trim() && Number.isFinite(n) && n >= 0 && n <= 600 ? Math.round(n) * 60_000 : REP_GAP_MS;
}

/** WaState key of a day Mkan's person is not available: `off 2026-11-20` (rep-word.ts) writes it. */
export const repOffKey = (day: string) => `rep-off:${day}`;
export const REP_OFF_PREFIX = "rep-off:";

/** What a slot check also needs beyond the weekly hours: the gap between viewings, and the days off (Kigali YYYY-MM-DD). */
export type SlotOpts = { gapMs?: number; off?: ReadonlySet<string> };

/**
 * Can the viewing be at `at`? `askableAt` is when the broker can first be asked (now, or 08:00 after quiet
 * hours); `busy` are the person's other viewings. The last start is an hour before their day ends.
 */
export function slotVerdict(at: Date, askableAt: Date, busy: readonly Date[], hours: RepHours = repHours(), opts: SlotOpts = {}): SlotVerdict {
  if (at.getTime() <= askableAt.getTime()) return "past";
  if (at.getTime() - askableAt.getTime() < MIN_LEAD_MS) return "soon";
  const k = new Date(at.getTime() + KIGALI_OFFSET_MS);
  const h = k.getUTCHours() + k.getUTCMinutes() / 60;
  if (!hours.days.includes(k.getUTCDay()) || h < hours.start || h > hours.end - 1) return "hours";
  // A day marked off (`off 2026-11-20`): nothing is offered on it, whatever the weekly hours say.
  if (opts.off?.has(k.toISOString().slice(0, 10))) return "off";
  const gap = opts.gapMs ?? repGapMs();
  if (busy.some((b) => Math.abs(b.getTime() - at.getTime()) < gap)) return "busy";
  return "ok";
}

/** The nearest time at or after `from` that works (half-hour steps, a fortnight at most); null when none does. */
export function nextSlot(from: Date, askableAt: Date, busy: readonly Date[], hours: RepHours = repHours(), opts: SlotOpts = {}): Date | null {
  const first = Math.max(from.getTime(), askableAt.getTime() + MIN_LEAD_MS);
  let t = Math.ceil(first / (30 * 60_000)) * 30 * 60_000;
  for (let i = 0; i < 14 * 48; i++, t += 30 * 60_000) {
    const at = new Date(t);
    if (slotVerdict(at, askableAt, busy, hours, opts) === "ok") return at;
  }
  return null;
}

/** Saturday viewings are offered from 10:00; on a month's last Saturday from noon, after Umuganda (08:00–11:00). */
const WEEKEND_FROM_HOUR = 10;
const UMUGANDA_CLEAR_HOUR = 12;
/** A weekend further off than this is not worth the wait: the next free day is offered instead. */
const WEEKEND_WITHIN_MS = 7 * 24 * HOUR_MS;

const isWeekend = (at: Date) => [0, 6].includes(new Date(at.getTime() + KIGALI_OFFSET_MS).getUTCDay());

/** The first free weekend time from `from`, on the weekend days the viewing hours include; null when there is none. */
function weekendSlot(from: Date, askableAt: Date, busy: readonly Date[], hours: RepHours, opts: SlotOpts): Date | null {
  const weekend = { ...hours, start: Math.max(hours.start, WEEKEND_FROM_HOUR), days: hours.days.filter((d) => d === 0 || d === 6) };
  if (weekend.days.length === 0) return null;
  const at = nextSlot(from, askableAt, busy, weekend, opts);
  if (!at) return null;
  const k = new Date(at.getTime() + KIGALI_OFFSET_MS);
  const lastSaturday = k.getUTCDay() === 6 && new Date(k.getTime() + 7 * 24 * HOUR_MS).getUTCMonth() !== k.getUTCMonth();
  if (!lastSaturday || k.getUTCHours() >= UMUGANDA_CLEAR_HOUR) return at;
  const noon = new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate(), UMUGANDA_CLEAR_HOUR) - KIGALI_OFFSET_MS);
  return weekendSlot(noon, askableAt, busy, hours, opts);
}

/**
 * Up to `n` times to offer, on different days when the diary allows: the nearest free slot, then one at least
 * 20 h later. The second is a weekend time when the first is a weekday and a weekend is near (docs/demand.md E4:
 * a tenant said weekdays are work days, and both times offered were weekdays). `askableAt` is when the line could
 * first write to a broker (08:00–20:00 Kigali).
 */
export function pickSlots(now: Date, busy: readonly Date[], opts: SlotOpts = {}, n = 2, hours: RepHours = repHours()): Date[] {
  const askableAt = firstSendableAt({ kind: "BROKER_REQUEST", label: null }, now);
  const out: Date[] = [];
  let from = now;
  for (let i = 0; i < n; i++) {
    const taken = [...busy, ...out];
    const weekend = i === 1 && !isWeekend(out[0]!) ? weekendSlot(from, askableAt, taken, hours, opts) : null;
    const at = weekend && weekend.getTime() - out[0]!.getTime() <= WEEKEND_WITHIN_MS ? weekend : nextSlot(from, askableAt, taken, hours, opts);
    if (!at) break;
    out.push(at);
    from = new Date(at.getTime() + 20 * HOUR_MS);
  }
  return out;
}

// ── the broker's answer ──────────────────────────────────────────────────────────────────────────

export type BrokerViewingReply =
  /** `place`: what they said beside the yes, when it reads as where to meet. */
  | { kind: "yes"; place: string | null }
  | { kind: "time"; at: Date }
  /** A day with no hour ("tomorrow is fine"): ask the hour. */
  | { kind: "day" }
  | { kind: "no" }
  | { kind: "taken" };

const PLACE_HINT = /\b(?:at|near|in front of|behind|next to|opposite|meet (?:me |us )?(?:at|near)|kuri|hafi ya|imbere ya|devant|pr[èe]s de)\b/i;
const TAKEN_RE = /\b(?:taken|rented(?: out)?|gone|no longer available|not available(?: any ?more)?|already (?:taken|rented|occupied)|occupied|yafashwe|yarafashwe|yaragiye|byaragiye|yarakodeshejwe|ntikiboneka|d[ée]j[àa] (?:pris|prise|lou[ée]e?))\b|أُجِّر|مؤجر|تم تأجير/i;
const NOT_THAT_DAY_RE = /\b(?:not|no|except|sauf|pas)\s+(?:today|tomorrow|tonight|this (?:morning|afternoon|evening)|aujourd'?hui|demain|uyu munsi|ejo)\b[,.;:]?/gi;

/**
 * What a broker's reply to "can you do {time}? 1 = yes, or send another" says. Another day and time is
 * read first ("yes but 3pm" is a new time, not a yes); then taken; then yes or no in the five languages
 * Kigali brokers write (intro-pure.ts readTermsReply). Null — a question, a hedge, "are you a bot?" — is
 * left to #mkan, as before.
 */
export function readBrokerViewingReply(text: string, now: Date): BrokerViewingReply | null {
  const t = text.trim();
  if (!t) return null;
  const r = parseBrokerReply(t);
  if (r.asksIfBot) return null;
  // "1" and "2" are the menu's, never an hour.
  const bare = t.replace(/[\s.!]/g, "");
  if (bare === "1") return { kind: "yes", place: null };
  if (bare === "2") return { kind: "no" };
  // The home itself is gone — said in words. A bare "no" here is about the time, not the home
  // (broker-reply.ts reads it as "not available", which is right for "is this available?").
  if (TAKEN_RE.test(t)) return { kind: "taken" };
  // "Not today, maybe Friday at 4": the day they ruled out is not the day they offer.
  const when = readViewingTime(t.replace(NOT_THAT_DAY_RE, " "), now);
  if (when && "at" in when) return { kind: "time", at: when.at };
  if (when) return { kind: "day" };
  const said = readTermsReply(t);
  if (said === "no") return { kind: "no" };
  // "It's available" (parseBrokerReply's yes) is not a yes to a time: only words that agree are.
  if (said === "yes") {
    const rest = t.replace(/^[\s,.!]*(?:yes|yeah|yep|ok(?:ay)?|sure|fine|yego|sawa|oui|ndiyo|ni byiza|byiza)\b[\s,.!]*/i, "").trim();
    return { kind: "yes", place: rest.length >= 6 && rest.length <= 120 && PLACE_HINT.test(rest) ? rest : null };
  }
  return null;
}

// ── words to the broker (as Mkan, Kinyarwanda first with English under it — broker-message.ts) ───

const hi = (name: string | null | undefined, word: string) => {
  const n = greetName(name);
  return n ? `${word} ${n}` : word;
};
const isFrench = (lang: string | null | undefined) => (lang ?? "").toUpperCase() === "FR";

/**
 * The tenant picked a time: one line to the broker with that exact time and the same /k link the first ask carried
 * (2026-11-29). `stale`: their yes is over STALE_YES_MS old, so it doubles as "is it still free?".
 */
export function viewingTimeAskMessage(v: { name?: string | null; lang?: string | null; title: string; link?: string | null; en: string; rw: string; fr?: string; /** "" (free mode): nobody from Mkan comes, so the line says nothing of one. */ rep: string; stale?: boolean }): string {
  const home = v.link ? `${v.title}\n${v.link}` : v.title;
  if (isFrench(v.lang))
    return `${hi(v.name, "Bonjour")}, ici Mkan. ${v.stale ? "Toujours libre ? " : ""}Notre locataire viendrait le ${v.fr ?? v.en} :\n${home}\n1 = oui, ou envoyez un autre moment.${v.rep ? ` ${v.rep} de Mkan l'accompagnera.` : ""}`;
  const rw = `${hi(v.name, "Muraho")}, ni Mkan. ${v.stale ? "Iracyahari? " : ""}Umukiriya wacu araza ${v.rw}:\n${home}\n1 = yego, cyangwa wohereze ikindi gihe.${v.rep ? ` ${v.rep} wo muri Mkan azazana na we.` : ""}`;
  const en = `${hi(v.name, "Hi")}, Mkan here. ${v.stale ? "Still free? " : ""}Our tenant comes ${v.en}. 1 = yes, or send another time.${v.rep ? ` ${v.rep} from Mkan will come with them.` : ""}`;
  return `${rw}\n\n${en}`;
}

/** The one nudge: the same time and the same link, short. */
export function viewingChaseMessage(v: { name?: string | null; lang?: string | null; en: string; rw: string; fr?: string; link?: string | null }): string {
  const link = v.link ? `\n${v.link}` : "";
  if (isFrench(v.lang)) return `${hi(v.name, "Bonjour")}, petit rappel de Mkan : la visite le ${v.fr ?? v.en}, c'est possible ?${link}\nRépondez 1 = oui, ou proposez un autre moment.`;
  return `${hi(v.name, "Muraho")}, ni Mkan nanone: gusura ${v.rw} birashoboka?${link}\nSubiza 1 = yego, cyangwa wohereze ikindi gihe.\n\n${hi(v.name, "Hi")}, a quick reminder from Mkan: can you do the viewing on ${v.en}?${link}\nReply 1 = yes, or send another time.`;
}

// ── where to meet ────────────────────────────────────────────────────────────────────────────────

/** What a home's Location row says about where it is (the columns, as the select reads them). */
export type PlaceFacts = { latitude: number | null; longitude: number | null; neighbourhood?: string | null; sector?: string | null } | null | undefined;

/**
 * Is the pin a real one? A broker lead with no pin is stored at the centre of Kigali (tiktok-mirror.ts), and
 * (0, 0) is "unset": neither tells a tenant where to go, so neither is ever sent as a map pin. Nor is a pin of three
 * decimals or fewer: those are area centres typed from the ad's area (2026-12-15: a tenant walked three hours to one).
 */
export function realPin(lat: number | null | undefined, lng: number | null | undefined): boolean {
  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6) return false;
  if (coarse(lat) && coarse(lng)) return false;
  return haversineKm(lat, lng, KIGALI.lat, KIGALI.lng) > 0.15;
}

const coarse = (n: number) => Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-6;

/** A link that opens the pin in any maps app. */
export const mapLink = (lat: number, lng: number) => `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;

/**
 * Where the tenant is told to meet: the place the broker named, else the home's own pin (a link), else its
 * area ("Kabeza"). Null when none is known — the broker is then asked where.
 */
export function meetingSpot(place: string | null | undefined, loc: PlaceFacts, lang: ConfirmLang = "en"): MeetingSpot {
  const named = place?.trim();
  if (named) return { kind: "place", text: named };
  if (loc && realPin(loc.latitude, loc.longitude)) return { kind: "pin", text: `📍 ${mapLink(loc.latitude!, loc.longitude!)}` };
  const area = zoneLabel(loc?.neighbourhood ?? loc?.sector ?? null, lang === "ar" || lang === "rw" || lang === "fr" ? lang : "en");
  return area ? { kind: "area", text: area } : null;
}

// ── the booking, to the broker and to Mkan's person ──────────────────────────────────────────────

/** The money the tenant asks about and no ad states: asked of the broker in the confirmation they already get (2026-11-29). */
const TERMS_Q = {
  en: " Could you also tell us: months of rent up front, deposit, commission, water and electricity?",
  rw: " Mutubwire kandi: amezi yo kwishyura mbere, ingwate, komisiyo, amazi n'amashanyarazi?",
  fr: " Pouvez-vous aussi nous dire : mois d'avance, caution, commission, eau et électricité ?",
};

/**
 * Their yes: it is booked — in the broker's language (EN / FR / RW, Broker.preferredLanguage), with the time,
 * where Mkan's person will be (the pin or area of the home when they did not name a spot) and who comes.
 * `askPlace`: they did not say where to meet, so the message asks. Kinyarwanda goes first with English
 * under it, as every message to a broker does (broker-message.ts).
 */
export function viewingBookedBrokerMessage(v: { en: string; fr?: string; rep: string; askPlace: boolean; lang?: string | null; rw?: string; spot?: MeetingSpot }): string {
  const spot = v.spot ?? null;
  const spotEn = !v.askPlace && !spot ? "" : spot?.kind === "place" ? ` Meeting at: ${spot.text}.` : spot?.kind === "pin" ? ` We'll come to the home's pin: ${spot.text}. Tell us if another spot is better.` : spot?.kind === "area" ? ` We'll come to ${spot.text}: where exactly should they meet you?` : " Where should they meet you?";
  const en = `Confirmed, thank you: ${v.en}. ${v.rep} from Mkan will be there with the tenant.${v.askPlace || spot?.kind === "place" ? spotEn : ""}${TERMS_Q.en} Murakoze!`;
  if (isFrench(v.lang)) {
    const spotFr = !v.askPlace && !spot ? "" : spot?.kind === "place" ? ` Rendez-vous : ${spot.text}.` : spot?.kind === "pin" ? ` Nous viendrons à l'emplacement du logement : ${spot.text}. Dites-nous si un autre endroit vous arrange mieux.` : spot?.kind === "area" ? ` Nous viendrons à ${spot.text} : où exactement doivent-ils vous retrouver ?` : " Où doivent-ils vous retrouver ?";
    return `Confirmé : ${v.fr ?? v.en}. ${v.rep} de Mkan sera là avec le locataire.${v.askPlace || spot?.kind === "place" ? spotFr : ""}${TERMS_Q.fr} Merci !`;
  }
  if ((v.lang ?? "").toUpperCase() === "RW") {
    const spotRw = !v.askPlace && !spot ? "" : spot?.kind === "place" ? ` Duhurira: ${spot.text}.` : spot?.kind === "pin" ? ` Tuzaza kuri iyi nzu: ${spot.text}. Mutubwire niba hari ahandi heza.` : spot?.kind === "area" ? ` Tuzaza ${spot.text}: ni hehe neza bagomba kubahurira?` : " Bagomba kubahurira he?";
    return `Byemejwe, murakoze: ${v.rw ?? v.en}. ${v.rep} wo muri Mkan azaba ahari hamwe n'umukiriya.${v.askPlace || spot?.kind === "place" ? spotRw : ""}${TERMS_Q.rw} Murakoze!\n\n${en}`;
  }
  return en;
}

/**
 * Free mode (2026-12-09): the broker is TOLD, not asked — the time is booked, the tenant's name and number, and "reply with
 * another time if it doesn't work". No Mkan person, no fee, no terms. Kinyarwanda first with English under it, French alone.
 */
export function viewingBookedFreeBrokerMessage(v: { en: string; fr?: string; rw?: string; lang?: string | null; tenant: string; tenantName?: string | null; spot?: MeetingSpot }): string {
  const who = [v.tenantName?.trim(), v.tenant].filter(Boolean).join(" ");
  const spot = v.spot ?? null;
  // No exact place known: this very message asks for it, so the tenant is never sent to an area's middle.
  const ask = spot?.kind !== "place" && spot?.kind !== "pin";
  const en = `Booked, thank you: ${v.en}. The tenant: ${who}. They will come to the home${spot ? ` (${spot.text})` : ""} and you meet them there.${ask ? " Please send the house's location here on WhatsApp, and a known place near it." : ""} If the time doesn't work, reply with another time. Murakoze!`;
  if (isFrench(v.lang)) return `Réservé, merci : ${v.fr ?? v.en}. Le locataire : ${who}. Il viendra au logement${spot ? ` (${spot.text})` : ""} et vous le retrouvez sur place.${ask ? " Envoyez ici la position de la maison sur WhatsApp, et un lieu connu à côté, s'il vous plaît." : ""} Si l'heure ne convient pas, répondez avec un autre moment. Merci !`;
  if ((v.lang ?? "").toUpperCase() === "RW") return `Byemejwe, murakoze: ${v.rw ?? v.en}. Umukiriya: ${who}. Azaza ku nzu${spot ? ` (${spot.text})` : ""} mukahurirayo.${ask ? " Mwatwoherereza hano location y'inzu kuri WhatsApp, n'ikintu kizwi kiri hafi yayo." : ""} Niba igihe kitabaye cyiza, musubize n'ikindi gihe. Murakoze!`;
  return en;
}

/**
 * One short line on a booking's message when the broker has agreed no share: Mkan's terms, in their language
 * (Kinyarwanda first with English under it, as every message to a broker). Their YES records the agreement.
 */
export function viewingShareAskLine(lang?: string | null): string {
  const pct = Math.round(MKAN_TERMS.pct * 100);
  const en = `One more thing, for the tenants Mkan brings you: we ask ${pct}% of your commission when they sign, and no viewing fee for them. Reply YES if that works for you.`;
  if (isFrench(lang)) return `Une dernière chose, pour les locataires que Mkan vous amène : nous demandons ${pct} % de votre commission à la signature, et aucun frais de visite pour eux. Répondez OUI si cela vous convient.`;
  if ((lang ?? "").toUpperCase() === "RW") return `Ikindi: ku bakiriya Mkan ibazanira, dusaba ${pct}% bya komisiyo yawe bamaze gusinya, kandi nta mafaranga yo gusura. Subiza YEGO niba bikunyuze.\n${en}`;
  return en;
}

/** Free mode: the broker named a time outside the viewing hours/days — the nearest one that works goes back to them. */
export const viewingHoursBrokerMessage = (v: { en: string; alt: string }) => `Thank you. We can only book viewings inside our viewing hours, so ${v.en} won't work. Could you do ${v.alt}? Reply 1 = yes, or send another time.`;

/** Free mode: the one FYI line to Mkan's person — nothing to do, the broker meets the tenant alone. */
export function viewingFreeRepMessage(v: { title: string; ref: string; en: string; place: string | null; tenant: string; broker: string | null }): string {
  return `FYI: a viewing is booked: ${v.title} (${v.ref}), ${v.en}${v.place ? `, ${v.place}` : ""}. Tenant ${v.tenant}${v.broker ? ` · broker ${v.broker}` : ""}. The broker meets the tenant alone; nobody from Mkan goes.`;
}

/** They named another time: it goes to the tenant first. */
export const viewingCounterAckMessage = (en: string) => `Thank you. I'll check ${en} with the tenant and confirm here.`;
/** Their other time does not work for Mkan's person: the nearest one that does. */
export const viewingRepCannotMessage = (v: { en: string; alt: string }) => `Thank you. We can't make ${v.en} on our side. Could you do ${v.alt}? Reply 1 = yes, or send another time.`;
/** A day with no hour. */
export const viewingWhatTimeBrokerMessage = () => "Thank you. What time on that day?";
/** They said no to the time: when, then? */
export const viewingWhenBrokerMessage = () => "No problem. Which day and time would work for you this week?";

/**
 * To Mkan's person, when a viewing is booked: everything they need to be there. An FYI — the line settled the
 * time with both sides and both have their confirmation; nothing waits for him but the walk.
 */
export function viewingRepMessage(v: { rep: string; title: string; ref: string; en: string; place: string | null; tenant: string; broker: string | null; share: string | null }): string {
  return [
    `${v.rep}, a viewing is booked: ${v.title} (${v.ref}), ${v.en}${v.place ? `, ${v.place}` : ""}.`,
    `Tenant ${v.tenant}${v.broker ? ` · broker ${v.broker}` : ""}.`,
    v.share ? `Mkan's share: ${v.share} (agreed).` : "No share agreed with this broker yet: settle it at the home (10% of their commission, free viewing).",
    "Confirm the terms there: months up front, deposit, commission, water and electricity.",
    "FYI: the line agreed this with the tenant and the broker; both have their confirmation. You just go.",
  ].join("\n");
}

// ── words to the tenant ──────────────────────────────────────────────────────────────────────────

/** The time cannot be done on Mkan's side: the nearest one that can. */
export function repBusyMessage(lang: Lang, v: { label: string; alt: string; rep: string }): string {
  if (lang === "ar") return `لا نستطيع في ${v.label}: يأتي معك ${v.rep} من مكان، وهذا الوقت غير متاح له. هل يناسبك ${v.alt}؟ أرسل «نعم»، أو يوماً ووقتاً آخرين.`;
  if (lang === "rw") return `${v.label} ntibishoboka: ${v.rep} wo muri Mkan azazana nawe, kandi icyo gihe ntaboneka. ${v.alt} byagushobokera? Subiza yego, cyangwa wohereze undi munsi n'isaha.`;
  if (lang === "fr") return `${v.label} ne marche pas : ${v.rep}, de Mkan, vient avec vous et n'est pas libre à ce moment-là. ${v.alt}, ça vous irait ? Répondez oui, ou envoyez un autre jour et une autre heure.`;
  if (lang === "sw") return `${v.label} haiwezekani: ${v.rep} wa Mkan anakuja nawe, na hana nafasi wakati huo. ${v.alt} inakufaa? Jibu ndiyo, au tuma siku na saa nyingine.`;
  return `We can't do ${v.label}: ${v.rep} from Mkan comes with you, and that time is not free for them. Can you do ${v.alt}? Reply yes, or send another day and time.`;
}

/** No time works in the next fortnight (the hours are set wrong, or the diary is full): say so plainly. */
export function noSlotMessage(lang: Lang): string {
  if (lang === "ar") return "لا أجد موعداً متاحاً قريباً. أرسل يوماً ووقتاً آخرين من فضلك.";
  if (lang === "rw") return "Sindabona igihe kiboneka vuba. Ohereza undi munsi n'isaha.";
  if (lang === "fr") return "Je ne trouve pas de créneau libre bientôt. Envoyez-moi un autre jour et une autre heure, s'il vous plaît.";
  if (lang === "sw") return "Sioni wakati wa wazi karibuni. Tafadhali tuma siku na saa nyingine.";
  return "I can't find a free time soon. Please send another day and time.";
}

/** The broker offers another time: the phrasebook's slot offer, with that one time on it. */
export const counterOfferMessage = (lang: Lang, v: { title: string; label: string }): string => phrase("slotOffer", lang, { home: v.title, slots: [v.label] });

/** The broker said no to the time and was asked for one. */
export function brokerCannotMessage(lang: Lang, v: { title: string; label: string }): string {
  if (lang === "ar") return `الوسيط لا يستطيع في ${v.label} لمعاينة «${v.title}». سألته عن موعد يناسبه، وسأراسلك هنا فور رده.`;
  if (lang === "rw") return `Komisiyoneri ntabasha ${v.label} ku gusura "${v.title}". Namubajije igihe cyamubera cyiza, nzakwandikira hano akimara gusubiza.`;
  if (lang === "fr") return `L'agent ne peut pas ${v.label} pour « ${v.title} ». Je lui ai demandé quel moment lui convient, je vous écris ici dès qu'il répond.`;
  if (lang === "sw") return `Dalali hawezi ${v.label} kwa "${v.title}". Nimemuuliza wakati unaomfaa, nitakuandikia hapa akijibu.`;
  return `The broker can't do ${v.label} for "${v.title}". I've asked them which time works, and I'll message you here as soon as they answer.`;
}

/** The broker has not confirmed the time after a chase / was nudged / the next broker was asked: the phrasebook's still-waiting line. */
export const viewingWaitMessage = (lang: Lang, title: string): string => phrase("brokerPending", lang, { home: title });
/** The broker was nudged: the tenant hears it in one short line. */
export const viewingNudgedTenantMessage = (lang: Lang, title: string): string => phrase("brokerPending", lang, { home: title });
/** The first broker stayed silent: the home's next broker was asked. */
export const viewingNextBrokerTenantMessage = (lang: Lang, title: string): string => phrase("brokerPending", lang, { home: title });

/** The tenant said yes to the broker's time: it is booked (the confirmation follows). */
export const bookingNowMessage = (lang: Lang, label: string, title?: string | null): string => phrase("bookingConfirmed", lang, { home: title, when: label });

/**
 * After 2 daytime hours of silence the one nudge; 2 more and the home's next broker is asked (up to MAX_TIME_BROKERS);
 * with nobody left, or after TELL_TENANT_AWAKE_HOURS, the tenant hears it is still open; a day older it is dropped.
 * `callRep` (2026-12-05): Mkan's person has not yet been sent the call card for this ask — at the same 2 hours it is
 * "call-rep" first; the sweep sends the card and plans again, so the nudge is not delayed.
 */
export const sweepPlan = (i: { askedAt: Date; chased: boolean; tenantTold: boolean; handedOn?: boolean; awakeMs: number; ageMs: number; inWindow: boolean; stage: ViewingTimeAsk["stage"]; callRep?: boolean }): "call-rep" | "chase" | "next-broker" | "tell-tenant" | "drop" | "wait" => {
  if (i.ageMs >= VIEWING_ASK_TTL_MS) return "drop";
  // Waiting on the tenant's yes to the broker's time: theirs to answer, nothing to chase.
  if (i.stage === "tenant" || !i.inWindow) return "wait";
  if (i.callRep && i.awakeMs >= CHASE_AWAKE_HOURS * HOUR_MS) return "call-rep";
  if (!i.chased && i.awakeMs >= CHASE_AWAKE_HOURS * HOUR_MS) return "chase";
  if (i.chased && !i.handedOn && i.awakeMs >= NEXT_BROKER_AWAKE_HOURS * HOUR_MS) return "next-broker";
  if (i.chased && !i.tenantTold && i.awakeMs >= TELL_TENANT_AWAKE_HOURS * HOUR_MS) return "tell-tenant";
  return "wait";
};

// ── the call card: a silent broker, a picked time, and Mkan's person phones (2026-12-05) ──────────

/** A tenant waiting on a home's broker for a viewing at `at` (a time ask, or a pick made before any broker said the home is free). */
export type RepCallWait = { taskId: string; listingId: number; at: Date };

/**
 * A tenant's pick of a time, from the chat's own record (AgentEvent `viewing_proposed`, tool `book_viewing`): it
 * outlives the WaState rows, which the next offer overwrites (12-01..12-04: five picks for K7106, no `wanted` left).
 */
export type PickFact = { taskId: string; listingId: number; at: Date; pickedAt: Date };

/**
 * The picks still waiting on a broker who never said the home is free: the time is ahead, the pick under
 * VIEWING_ASK_TTL_MS old, not booked. `due`: some tenant on the home has waited CHASE_AWAKE_HOURS of daytime. A home with a
 * broker's yes is the time ask's (a `viewing-time:` row), so it is left to that. The clock starts at the pick, never at
 * the ask: K7106's ask was never sent, which is exactly when Mkan's person has to phone.
 */
export function silentPicks(picks: readonly PickFact[], opts: { now: Date; answered: ReadonlySet<number>; booked?: ReadonlySet<string> }): { waits: RepCallWait[]; due: Set<number> } {
  const waits: RepCallWait[] = [];
  const due = new Set<number>();
  for (const p of picks) {
    if (opts.answered.has(p.listingId) || opts.booked?.has(`${p.taskId}:${p.listingId}`)) continue;
    if (p.at.getTime() <= opts.now.getTime() || opts.now.getTime() - p.pickedAt.getTime() >= VIEWING_ASK_TTL_MS) continue;
    waits.push({ taskId: p.taskId, listingId: p.listingId, at: p.at });
    if (awakeMs(p.pickedAt, opts.now) >= CHASE_AWAKE_HOURS * HOUR_MS) due.add(p.listingId);
  }
  return { waits, due };
}

/** One card per home that is due: the soonest time ahead, and how many tenants (distinct chats) wait on the home. */
export function repCallCards(waits: readonly RepCallWait[], due: ReadonlySet<number>, now: Date): { listingId: number; at: Date; tenants: number }[] {
  const out: { listingId: number; at: Date; tenants: number }[] = [];
  for (const listingId of [...due].sort((a, b) => a - b)) {
    const mine = waits.filter((w) => w.listingId === listingId && w.at.getTime() > now.getTime());
    if (mine.length === 0) continue;
    out.push({ listingId, at: new Date(Math.min(...mine.map((w) => w.at.getTime()))), tenants: new Set(mine.map((w) => w.taskId)).size });
  }
  return out;
}

/** The outbox label of a home's call card: one a Kigali day (`day` = YYYY-MM-DD), the same way book() labels `rep-viewing:`. */
export const repCallLabel = (listingId: number, day: string) => `rep-call:${listingId}:${day}`;

/**
 * To Mkan's person: a broker has not answered a time a tenant picked, so he phones. Short English, one home, no
 * promise. There is no written word that answers for a broker (rep-word-pure.ts), so it ends on "call them".
 * `why`: `free` — the broker never said if the home is free · `time` — they were asked the time and have not answered.
 */
export function repCallMessage(v: { rep: string; title: string; ref: string; broker: { name?: string | null; phone?: string | null; handle?: string | null } | null; en: string; tenants: number; why: "free" | "time" }): string {
  const who = v.broker ? [v.broker.name?.trim(), v.broker.phone?.trim(), v.broker.handle ? `@${v.broker.handle.replace(/^@/, "")}` : null].filter(Boolean).join(" · ") : "";
  return [
    `📞 ${v.rep}, a broker is silent: ${v.title} (${v.ref}).`,
    `Broker: ${who || "no number on record, check the ad"}`,
    `Tenant's time: ${v.en} · ${v.tenants} ${v.tenants === 1 ? "tenant waits" : "tenants wait"} on this home.`,
    `${v.why === "free" ? "They have not said if it is free." : "They have not confirmed the time."} Call them.`,
  ].join("\n");
}

/** The next broker of a home to put a time to: not one already tried, at most MAX_TIME_BROKERS in all. */
export function nextBrokerFor<T extends { phone: string }>(candidates: readonly T[], tried: readonly string[]): T | null {
  if (tried.length >= MAX_TIME_BROKERS) return null;
  const done = new Set(tried.map((p) => p.replace(/\D/g, "")));
  return candidates.find((c) => !done.has(c.phone.replace(/\D/g, ""))) ?? null;
}

// ── when the home is not yet confirmed, or cannot be settled ─────────────────────────────────────

/** The tenant named a time for a home no broker has confirmed yet: the line checks the home first, then the time. */
export function checkingHomeFirstMessage(lang: Lang, label: string): string {
  if (lang === "ar") return `تمام: ${label}. أتأكد أولاً من الوسيط أن المنزل ما زال متاحاً، ثم أثبّت الموعد وأراسلك هنا.`;
  if (lang === "rw") return `Yego: ${label}. Ndabanza kubaza komisiyoneri niba inzu iracyahari, hanyuma nemeze igihe, nzakwandikira hano.`;
  if (lang === "fr") return `C'est noté : ${label}. Je vérifie d'abord auprès de l'agent que le logement est toujours libre, puis je confirme l'heure et je vous écris ici.`;
  if (lang === "sw") return `Sawa: ${label}. Kwanza nakagua na dalali kama nyumba bado ipo, kisha nathibitisha wakati na kukuandikia hapa.`;
  return `Got it: ${label}. I'm first checking with the broker that the home is still free, then I'll lock the time and message you here.`;
}

/** No broker the line may write to has this home: it says so and moves to the next one. */
export function noBrokerMessage(lang: Lang): string {
  if (lang === "ar") return "لم أستطع الوصول إلى وسيط هذا المنزل الآن. هل أتحقق من منزل آخر لك؟ أرسل رقمه أو رمزه.";
  if (lang === "rw") return "Sinabashije kubona komisiyoneri w'iyi nzu ubu. Ushaka ko ndeba indi? Ohereza nimero cyangwa kode yayo.";
  if (lang === "fr") return "Je ne peux pas joindre l'agent de ce logement pour l'instant. Je vous en vérifie un autre ? Envoyez son numéro ou son code.";
  if (lang === "sw") return "Siwezi kumpata dalali wa nyumba hii sasa. Nikagulie nyingine? Tuma namba au msimbo wake.";
  return "I can't reach the broker of this home right now. Want me to check another one for you? Send its number or code.";
}

/** The home was taken while the time was being arranged: the phrasebook's "just got taken, shall I look for another". */
export const homeGoneMessage = (lang: Lang, title?: string | null): string => phrase("homeTaken", lang, { home: title });

/** Why the line did not settle a time itself (settleViewingTime's `fallback`). */
export type FallbackWhy = "auto-off" | "sends-off" | "test-number" | "no-whatsapp";

/**
 * The one #mkan card left for a viewing: an FYI that says why the line stopped and what it is doing next, plus the
 * hand-booking command for the cases where only a person can move it. Never "agree it by hand" as the first word.
 */
export function viewingFallbackCard(v: { title: string; ref: string; label: string; why: FallbackWhy; tenant: string; broker: string; command: string; rep: string }): string {
  const head = `📅 *FYI — viewing asked* — ${v.title} (${v.ref}), *${v.label}*\nTenant: ${v.tenant} · Broker: ${v.broker}`;
  switch (v.why) {
    case "auto-off":
      return `${head}\nThe line's own booking is switched off (MKAN_VIEWING_AUTO=off), so it told the tenant it is confirming and sent the broker nothing. Turn it on and the next time asked is settled by itself; for this one: ${v.command}`;
    case "sends-off":
      return `${head}\nBroker sends are paused, so nothing went to the broker. The tenant was told the time is being confirmed. The line settles times by itself again as soon as sends are on; for this one: ${v.command}`;
    case "test-number":
      return `${head}\nA team number: a rehearsal, so the line did not message the broker. For a real booking: ${v.command}`;
    case "no-whatsapp":
      return `${head}\nA web tenant with no WhatsApp number: the line can't message them, so nothing went to the broker. Their time is on their card in /find. For this one: ${v.command}`;
  }
}
