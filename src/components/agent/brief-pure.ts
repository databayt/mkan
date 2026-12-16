/**
 * The demand-led broker brief (2026-11-29) — pure half. When a tenant's brief is real (an area or a budget) and
 * pre-verify found fewer than BRIEF_BELOW homes a broker already confirmed, ONE batched brief goes to the most
 * responsive brokers who work that area (those who answered come before those who never did, 2026-12-12): "A tenant is ready to view this week: …. Do you have one free? We could
 * come Thursday 4pm or Saturday 10am." A broker's reply that offers a home becomes a lead and an offer line to
 * the tenant (broker-inbox.ts, labelled as the broker's word — never verified Mkan data).
 *
 * It rides the same lane as every other broker message — the outbox (BROKER_ASK, brokerId, tenantRequestId): one
 * message per broker per Kigali day, 08:00–20:00, the weekly budget and rest, the broker-sends gate, and
 * MKAN_WA_OUTBOX all still apply. On top, this file's own rules keep it from nagging: no broker who was messaged
 * in the last BRIEF_GAP_HOURS, none who was asked BRIEF_SILENT_ASKS times and never answered, and a tenant gets
 * one brief per BRIEF_GAP_HOURS.
 *
 * Counted from AgentEvents, so /monetize can read it without a schema change — see `briefCounts`.
 */
import { brokerFitScore, type BrokerFit } from "./demand-pure";
import { greetName, needLines, needSummary, shortRwf } from "./broker-message";
import { brokerRest } from "../../../scripts/wa/outbox-pure";
import { nextSendAt } from "./broker-care-pure";
import type { Requirements } from "./requirements";

/** Brokers one brief reaches, at most. */
export const BRIEF_BROKERS = 5;
/** A brief goes out only when fewer than this many homes are broker-confirmed after pre-verify. */
export const BRIEF_BELOW = 2;
/** The same broker (or tenant) is not briefed again within this many hours. */
export const BRIEF_GAP_HOURS = 72;
/**
 * The gap for a broker who answers (answered an ask, and not silent on the last two): a day, not three. Of 82 asks
 * in 30 days only 18 brokers ever answered, and a tenant's earlier ask to one of them kept the brief away for
 * three days, so the brief went to brokers who do not answer (2026-12-15). The outbox's one message a Kigali day
 * and its weekly rest still bound it.
 */
export const BRIEF_ANSWERING_GAP_HOURS = 24;
/** Sent asks without one answer before a broker is never briefed (the same line as recency-pure.ts SILENT_ASKS). */
export const BRIEF_SILENT_ASKS = 3;
/** Outbox labels: `brief:<name>`, so the Slack fallback card and the inbox can tell it from an availability ask. */
export const BRIEF_LABEL = "brief:";
export const isBriefLabel = (label: string | null | undefined): boolean => !!label && label.startsWith(BRIEF_LABEL);

type Lang = "EN" | "FR" | "RW";
const langOf = (l: string | null | undefined): Lang => (l === "FR" || l === "RW" ? l : "EN");

/** Hours a broker has to answer a brief before the first time it offers. */
export const BRIEF_LEAD_HOURS = 4;
/** The moment a brief's times are counted from: when the line may send it, plus the time to answer. */
export const briefSlotsFrom = (now: Date): Date => new Date(nextSendAt(now).getTime() + BRIEF_LEAD_HOURS * 3_600_000);

/** Is a brief called for: a real brief, and fewer than BRIEF_BELOW homes a broker confirmed. */
export const briefDue = (confirmed: number, realBrief: boolean): boolean => realBrief && confirmed < BRIEF_BELOW;

/** One broker, with what the picker needs: the directory row plus the outbox and answer history. */
export interface BriefBroker extends Omit<BrokerFit, "lastAskedAt"> {
  relationship?: string | null;
  preferredLanguage?: string | null;
  contactName?: string | null;
  /** Availability/demand asks sent to them and answered by them, the last 90 days (broker-rank.ts answerStats). */
  askedLong: number;
  answeredLong: number;
  /** Median minutes they took to answer those asks, and whether the last two went unanswered. */
  answerMinutes?: number | null;
  lastTwoSilent?: boolean;
  /** Their last WhatsApp message to Mkan (Broker.lastReplyAt). */
  lastReplyAt?: Date | null;
  /** When asks and briefs reached this number in the last REST_DAYS: what the outbox's rest reads. */
  sentAts?: Date[];
  /** The newest ask or brief that reached or waits for this number (any kind, not skipped or failed). */
  lastContactAt: Date | null;
  /** A message to them is queued, or went out today (Kigali): the outbox allows one a day. */
  heldToday: boolean;
}

/** Why a broker is not briefed now, or null when they may be. */
export function briefBlock(b: BriefBroker, now: Date): "opted-out" | "paused" | "no-number" | "recent" | "today" | "silent" | "resting" | null {
  if (b.optOut) return "opted-out";
  if (b.relationship === "PAUSED" || b.relationship === "DO_NOT_CONTACT") return "paused";
  if (b.phones.length === 0) return "no-number";
  if (b.heldToday) return "today";
  const gap = b.answeredLong > 0 && !b.lastTwoSilent ? BRIEF_ANSWERING_GAP_HOURS : BRIEF_GAP_HOURS;
  if (b.lastContactAt && now.getTime() - b.lastContactAt.getTime() < gap * 3_600_000) return "recent";
  if (b.askedLong >= BRIEF_SILENT_ASKS && b.answeredLong === 0) return "silent";
  // The outbox would only hold it until it went stale (outbox-pure.ts): the place goes to another broker.
  if (brokerRest(b.sentAts ?? [], b.lastReplyAt ?? null, now)) return "resting";
  return null;
}

/** A broker who wrote to Mkan within this many days counts as one who talks back. */
export const BRIEF_REPLY_DAYS = 30;

/**
 * Who answers, in the order they are briefed: 0 — answered one of our asks (and not silent on the last two);
 * 1 — wrote to Mkan lately; 2 — has never been heard from. Fit for the area never lifts a broker over a tier.
 */
export function briefTier(b: BriefBroker, now: Date): 0 | 1 | 2 {
  if (b.answeredLong > 0 && !b.lastTwoSilent) return 0;
  return b.lastReplyAt && now.getTime() - b.lastReplyAt.getTime() < BRIEF_REPLY_DAYS * 86_400_000 ? 1 : 2;
}

/**
 * The brokers to brief: only those who work the tenant's area (demand-pure.ts brokerFitScore), those who answer
 * first (briefTier), then by fit and their own answer rate — smoothed, so one ask is not a verdict — and the faster
 * one on a tie. Up to `limit`.
 */
export function pickBriefBrokers<T extends BriefBroker>(brokers: readonly T[], r: Requirements, now: Date, limit = BRIEF_BROKERS): T[] {
  return brokers
    .filter((b) => briefBlock(b, now) === null)
    .map((b) => {
      const fit = brokerFitScore({ ...b, replyMinutes: b.answerMinutes ?? b.replyMinutes, lastAskedAt: null }, r, now);
      return { b, tier: briefTier(b, now), s: fit == null ? null : fit + Math.round(((b.answeredLong + 1) / (b.askedLong + 2)) * 30) };
    })
    .filter((x): x is { b: T; tier: 0 | 1 | 2; s: number } => x.s !== null)
    .sort((x, y) => x.tier - y.tier || y.s - x.s || (x.b.answerMinutes ?? Infinity) - (y.b.answerMinutes ?? Infinity))
    .slice(0, limit)
    .map((x) => x.b);
}

/** The tenant's need as the brief says it: "1-bed, Kimironko, up to 150k" — only what the tenant stated. */
export function briefNeed(r: Requirements): string {
  const district = r.district ? r.district.charAt(0) + r.district.slice(1).toLowerCase() : null;
  const size = r.bedrooms === 0 ? "studio" : r.bedrooms != null ? `${r.bedrooms}-bed` : r.homeType === "room" ? "room" : r.homeType === "house" ? "house" : null;
  return [size, r.neighbourhood ?? district, r.maxPrice ? `up to ${shortRwf(r.maxPrice)}` : null].filter(Boolean).join(", ");
}

export interface BriefVoice {
  introduce: boolean;
  name?: string | null;
  lang?: string | null;
  /** Two labels per language, e.g. ["Thu 3 Dec, 16:00", "Sat 5 Dec, 10:00"]. */
  slots?: { en: string; rw: string; fr?: string }[];
}

/**
 * The brief, in the broker's language, short and honest: a tenant exists, here is the need, do you have one free,
 * and the times Mkan's person can be at the house. It states no price or availability of any home.
 */
export function briefMessage(r: Requirements, voice: BriefVoice): string {
  const lang = langOf(voice.lang);
  const name = greetName(voice.name);
  const need = briefNeed(r);
  const slots = (voice.slots ?? []).slice(0, 2);
  const join = lang === "FR" ? " ou le " : lang === "RW" ? " cyangwa " : " or ";
  const when = slots.map((s) => (lang === "RW" ? s.rw : lang === "FR" ? (s.fr ?? s.en) : s.en)).join(join);
  const line = needLines(r)[lang] || needSummary(r).they;
  if (lang === "FR") {
    const hi = `Bonjour${name ? ` ${name}` : ""}`;
    const body = `${line} Il est prêt à visiter cette semaine${need ? ` (${need})` : ""}. Avez-vous un logement libre ? ${when ? `On pourrait passer le ${when}.` : "Quel jour vous conviendrait ?"} Photos et prix, svp.`;
    return voice.introduce ? `${hi}, ici Mkan. Nous aidons des gens à trouver un logement à Kigali et nous les amenons chez des courtiers comme vous.\n${body}\nSi vous ne souhaitez plus nos messages, répondez stop.` : `${hi}, ici Mkan. ${body}`;
  }
  if (lang === "RW") {
    const hi = `Muraho${name ? ` ${name}` : ""}`;
    const body = `${line} Yiteguye kureba inzu muri iki cyumweru${need ? ` (${need})` : ""}. Hari iyo mufite ihari? ${when ? `Twaza ${when}.` : "Ni uwuhe munsi mwemera?"} Mwohereze amafoto n'igiciro.`;
    return voice.introduce ? `${hi}, ni Mkan. Dufasha abantu kubona inzu i Kigali tukabazana ku ba komisiyoneri nkawe.\n${body}\nNiba udashaka ko tukwandikira, subiza stop.` : `${hi}, ni Mkan. ${body}`;
  }
  const hi = `Hi${name ? ` ${name}` : " there"}`;
  const body = `A tenant is ready to view this week${need ? `: ${need}` : ""}. Do you have one free? ${when ? `We could come ${when}.` : "Which day suits you?"} Photos and the price please.`;
  return voice.introduce ? `${hi}, this is Mkan. We help people find homes in Kigali and bring them to brokers like you.\n${body}\nIf you'd rather we didn't message you, just reply stop.` : `${hi}, Mkan here. ${body}`;
}

/** A brief's id is its tenant request's; the pair (briefId, brokerId) is one message. */
export interface BriefSentPayload {
  brief: true;
  briefId: string;
  brokerId: string;
  need: string;
}
export interface BriefOfferPayload {
  brief: true;
  briefId: string;
  brokerId: string;
  offered: { place: string | null; bedrooms: number | null; priceMonth: number | null; link?: string | null; text: string };
}

/** The AgentEvent kinds (types.ts EventKind) a brief writes: a sent message, and a broker's offering reply. */
export const BRIEF_SENT_KIND = "broker_contact_started";
export const BRIEF_OFFER_KIND = "broker_replied";

/**
 * What /monetize counts. Give it AgentEvent rows (`{ kind, payload }`, any window): `briefsSent` is the briefs that
 * went to a broker (one per tenant request × broker), `briefsWithOffer` those a broker answered with a home. A
 * broker who offers twice counts once.
 */
export function briefCounts(events: readonly { kind: string; payload?: unknown }[]): { briefsSent: number; briefsWithOffer: number } {
  const key = (p: { briefId?: unknown; brokerId?: unknown }) => `${String(p.briefId)}:${String(p.brokerId)}`;
  const sent = new Set<string>();
  const offered = new Set<string>();
  for (const e of events) {
    const p = e.payload as { brief?: unknown; briefId?: unknown; brokerId?: unknown; offered?: unknown } | null | undefined;
    if (!p || p.brief !== true || p.briefId == null || p.brokerId == null) continue;
    if (e.kind === BRIEF_SENT_KIND) sent.add(key(p));
    else if (e.kind === BRIEF_OFFER_KIND && p.offered) offered.add(key(p));
  }
  return { briefsSent: sent.size, briefsWithOffer: offered.size };
}

/** Does a broker's reply to a brief offer a home: a rent with a place or size, or photos with a rent, or a link/video. */
export function readsAsOffer(text: string, photoCount: number, r: { price: number | null; priceUsd: number | null; place: string | null; bedrooms: number | null }): { priced: boolean; link: string | null } | null {
  const priced = (r.price != null || r.priceUsd != null) && (r.place != null || r.bedrooms != null || photoCount > 0);
  const link = text.match(/https?:\/\/\S+/i)?.[0] ?? null;
  if (priced) return { priced: true, link };
  if (link || photoCount > 0) return { priced: false, link };
  return null;
}

/**
 * The line the tenant gets when a broker offers a home to their brief — labelled as the broker's word, not
 * Mkan's verified data, and with no promise it is free: "A broker says they have …".
 */
export function brokerOfferLine(lang: "en" | "ar" | "rw" | "fr", o: { place: string | null; bedrooms: number | null; priceMonth: number | null }): string {
  const bits = [o.bedrooms === 0 ? "studio" : o.bedrooms != null ? `${o.bedrooms}-bed` : null, o.place, o.priceMonth ? `${shortRwf(o.priceMonth)} a month` : null].filter(Boolean).join(", ");
  if (lang === "ar") return `وسيط يقول إن عنده منزلاً${bits ? ` (${bits})` : ""}. هذا كلام الوسيط ولم نتحقق منه بعد. هل تريد أن أرتب لك زيارة؟`;
  if (lang === "fr") {
    const frBits = [o.bedrooms === 0 ? "studio" : o.bedrooms != null ? `${o.bedrooms} ch.` : null, o.place, o.priceMonth ? `${shortRwf(o.priceMonth)} par mois` : null].filter(Boolean).join(", ");
    return `Un courtier dit en avoir un${frBits ? ` (${frBits})` : ""}. C'est la parole du courtier, Mkan ne l'a pas encore vérifié. Voulez-vous le visiter ?`;
  }
  if (lang === "rw") return `Umukomisiyoneri avuga ko afite inzu${bits ? ` (${bits})` : ""}. Ni ibyo yavuze, Mkan ntirabigenzura. Wifuza ko tuyisura?`;
  return `A broker says they have one${bits ? `: ${bits}` : ""}. That is the broker's word, not checked by Mkan yet. Want to see it?`;
}
