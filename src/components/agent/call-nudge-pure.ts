/**
 * A call to the Mkan line becomes a chat (2026-11-30) — pure, no db.
 *
 * The line is the owner's own phone, so a call must still ring; nothing here rejects it. When a call is missed
 * (or declined) the caller gets ONE short chat message in their language, asking the two things the agent needs
 * (area, budget). It never promises a call back — a person ringing back is not something the line can promise.
 * Why: most people who ring a rental line would rather be answered in writing, and the chat is where the
 * shortlist, the broker ask and the viewing live. Evolution API v2 sends the Baileys `call` event as webhook
 * event "call" (docs/calls.md); the I/O half is call-nudge.ts.
 */
import { isLang, type Lang } from "./language";

export const CALL_NUDGE_KIND = "call_nudge";
/** One nudge per caller per day. */
export const NUDGE_GAP_MS = 24 * 3_600_000;
/** A call event older than this is a replay after a reconnect, not a call someone is waiting on. */
export const STALE_CALL_MS = 10 * 60_000;
/** After the ring starts, wait this long for an answer before treating the call as missed (an "accept" cancels it). */
export const OFFER_WAIT_MS = 25_000;
/** We were typing to this person a moment ago: a call mid-chat needs no "hi, it's Mkan". */
export const RECENT_CHAT_MS = 60 * 60_000;

export type CallStatus = "offer" | "ringing" | "timeout" | "reject" | "accept" | "terminate" | "unknown";

export interface CallEvent {
  id: string;
  /** The caller's jid as given: `<digits>@s.whatsapp.net` or `<id>@lid`. */
  from: string;
  chatId: string | null;
  status: CallStatus;
  isVideo: boolean;
  isGroup: boolean;
  /** When the call started, ms; null when the event carried no date. */
  at: number | null;
}

const STATUSES: readonly CallStatus[] = ["offer", "ringing", "timeout", "reject", "accept", "terminate"];

/**
 * Evolution v2 posts `{ event: "call", instance, data }`; data is the Baileys call object
 * (`{ chatId, from, id, date, offline, status, isVideo, isGroup }`), one object or a list. Anything else → [].
 */
export function callsOf(payload: unknown): CallEvent[] {
  const p = payload as { event?: unknown; data?: unknown } | null;
  if (!p || typeof p.event !== "string" || !/^call$/i.test(p.event.trim())) return [];
  const list = Array.isArray(p.data) ? p.data : p.data ? [p.data] : [];
  const out: CallEvent[] = [];
  for (const raw of list) {
    const c = raw as Record<string, unknown> | null;
    const id = typeof c?.id === "string" ? c.id : "";
    const from = typeof c?.from === "string" && c.from ? c.from : typeof c?.chatId === "string" ? c.chatId : "";
    if (!id || !from) continue;
    const status = typeof c?.status === "string" && (STATUSES as readonly string[]).includes(c.status) ? (c.status as CallStatus) : "unknown";
    const t = typeof c?.date === "string" || typeof c?.date === "number" ? new Date(c.date as string | number).getTime() : NaN;
    const chatId = typeof c?.chatId === "string" ? c.chatId : null;
    out.push({
      id,
      from,
      chatId,
      status,
      isVideo: c?.isVideo === true,
      isGroup: c?.isGroup === true || from.endsWith("@g.us") || !!chatId?.endsWith("@g.us"),
      at: Number.isFinite(t) ? t : null,
    });
  }
  return out;
}

/** The digits of a `<digits>@s.whatsapp.net` jid; null for an @lid (needs the alias lookup), a group or junk. */
export function phoneOfJid(jid: string): string | null {
  const m = /^(\d{6,15})(?::\d+)?@s\.whatsapp\.net$/.exec(jid.trim());
  return m ? m[1]! : null;
}

export const lidOfJid = (jid: string): string | null => (jid.trim().endsWith("@lid") ? jid.trim() : null);

/** What to do with a call event now. */
export type CallStep = "wait" | "send" | "mark-answered" | "ignore";

/**
 * "offer" starts the ring: wait, then look again (the owner may pick up). "timeout" and "reject" are a missed or
 * declined call: send. "accept" means a person answered: remember it so the waiting offer stays silent.
 * "ringing", "terminate" and the rest carry nothing new.
 */
export function stepFor(e: Pick<CallEvent, "status" | "isGroup" | "at">, now: number): CallStep {
  if (e.isGroup) return "ignore";
  if (e.at !== null && now - e.at > STALE_CALL_MS) return "ignore";
  if (e.status === "accept") return "mark-answered";
  if (e.status === "offer") return "wait";
  if (e.status === "timeout" || e.status === "reject") return "send";
  return "ignore";
}

export interface NudgeFacts {
  /** The caller's digits. */
  phone: string;
  /** The line's own number, the team's test phones, STOP-ers, brokers, Abdout's personal list. */
  own: ReadonlySet<string>;
  blocked: boolean;
  /** Who the caller is when known (contact-kind.ts label). Only people looking for a home, or not yet known, get the nudge. */
  kind: string | null;
  /** When this caller last got a nudge (ms), or null. */
  lastNudgeAt: number | null;
  /** When the line last sent this caller anything (ms), or null. */
  lastSentAt: number | null;
  /** A person answered this call (an "accept" was seen). */
  answered: boolean;
  now: number;
}

export type NudgeVerdict = { send: true } | { send: false; why: "own" | "blocked" | "kind" | "deduped" | "answered" | "mid-chat" | "no-phone" };

/** Should this caller get the nudge? The first reason that says no is returned, so the ledger can show why. */
export function nudgeVerdict(f: NudgeFacts): NudgeVerdict {
  if (!f.phone) return { send: false, why: "no-phone" };
  if (f.own.has(f.phone)) return { send: false, why: "own" };
  if (f.blocked) return { send: false, why: "blocked" };
  if (f.kind && f.kind !== "tenant" && f.kind !== "unknown") return { send: false, why: "kind" };
  if (f.answered) return { send: false, why: "answered" };
  if (f.lastNudgeAt !== null && f.now - f.lastNudgeAt < NUDGE_GAP_MS) return { send: false, why: "deduped" };
  if (f.lastSentAt !== null && f.now - f.lastSentAt < RECENT_CHAT_MS) return { send: false, why: "mid-chat" };
  return { send: true };
}

// ── the words ───────────────────────────────────────────────────────────────
// Own phrases (not phrasebook-pure.ts): the phrasebook's kinds are about a home already in play. Same house style —
// short, warm, local; one question pair; no promise that anyone will call or reply by a time.
// review: native — rw, sw, fr, ar drafted, not yet read by a native speaker.
const NUDGE: Record<Lang, string> = {
  en: "Hi, it's Mkan 👋 We're quickest here on chat. Which area and what budget are you looking for?",
  rw: "Muraho, turi Mkan 👋 Hano kuri chat ni ho dusubiza vuba. Ushaka inzu mu karere kahe, kandi ingengo yawe ni angahe?",
  fr: "Bonjour, ici Mkan 👋 C'est ici, par message, que nous répondons le plus vite. Quel quartier et quel budget cherchez-vous ?",
  sw: "Hujambo, hapa ni Mkan 👋 Tunajibu haraka zaidi hapa kwa ujumbe. Unatafuta eneo gani, na bajeti yako ni kiasi gani?",
  ar: "أهلاً، معك مكان 👋 أسرع طريقة نرد بها هي الرسائل هنا. في أي منطقة تبحث وما هي ميزانيتك؟",
};

/** Country calling codes → the language a first-time caller most likely reads (a guess, only when nothing else is known). */
const BY_PREFIX: [string, Lang][] = [
  ["249", "ar"], ["966", "ar"], ["971", "ar"], ["965", "ar"], ["974", "ar"], ["973", "ar"], ["968", "ar"], ["962", "ar"], ["964", "ar"], ["20", "ar"],
  ["254", "sw"], ["255", "sw"],
  ["33", "fr"], ["32", "fr"], ["243", "fr"], ["257", "fr"],
];

export function langFromPhone(phone: string): Lang {
  return BY_PREFIX.find(([p]) => phone.startsWith(p))?.[1] ?? "en";
}

/** The message: the person's stored language, else the country-code guess. */
export function nudgeText(lang: Lang | null | undefined, phone = ""): string {
  const l: Lang = isLang(lang) ? lang : langFromPhone(phone);
  return NUDGE[l];
}

export const nudgeLangs = (): Lang[] => Object.keys(NUDGE) as Lang[];

/** WaState keys. */
export const nudgeKey = (phone: string) => `call-nudge:${phone}`;
export const callAnsweredKey = (callId: string) => `call-acc:${callId}`;
export const callLogKey = (callId: string) => `call-log:${callId}`;
