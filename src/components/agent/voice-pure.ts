/**
 * The voice's pure half (2026-11-29): the prompt, the guard, the repeat checks and the language checks
 * the chat eval reuses. voice.ts owns the model call; nothing here touches a network or a db.
 */
import { detectLang, langScores, LANG_NAMES, LANGS, type Lang } from "./language";
import { FILLER_RE } from "./filler-pure";
import { phraseVariants, type PhraseFacts, type PhraseKind } from "./phrasebook-pure";

// ── repeats ──────────────────────────────────────────────────────────────────

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFC")
    .replace(/https?:\/\/\S+/g, " url ")
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/** The sentences of a message, normalized; short scraps ("ok", "Hi") are dropped. */
export function sentencesOf(text: string): string[] {
  return text
    .split(/(?<=[.!?؟…])\s+|\n+/)
    .map(norm)
    .filter((s) => s.split(" ").length >= 3 && s.length >= 12);
}

/** A sentence of `text` that Mkan already said in this chat (normalized), or null. */
export function findRepeatedSentence(text: string, sentHistory: readonly string[]): string | null {
  const prior = new Set(sentHistory.flatMap(sentencesOf));
  return sentencesOf(text).find((s) => prior.has(s)) ?? null;
}

/** Eval hook: the message repeats a sentence already sent in the chat. */
export const repeatsSentence = (text: string, sentHistory: readonly string[]): boolean => findRepeatedSentence(text, sentHistory) !== null;

const wordSet = (s: string) => new Set(norm(s).split(" ").filter((w) => w.length > 2));

/** Whether sending `text` would repeat the chat: the same sentence again, or a message nearly word for word like an earlier one. */
export function isRepeat(text: string, sentHistory: readonly string[]): boolean {
  if (repeatsSentence(text, sentHistory)) return true;
  const a = wordSet(text);
  if (a.size < 4) return sentHistory.some((p) => norm(p) === norm(text));
  return sentHistory.some((p) => {
    const b = wordSet(p);
    if (b.size < 4) return false;
    let shared = 0;
    for (const w of a) if (b.has(w)) shared++;
    return shared / (a.size + b.size - shared) >= 0.8;
  });
}

// ── mixed language ───────────────────────────────────────────────────────────

/**
 * Whether one message is in two languages ("Mbabarira gutinda kugusubiza. Hi, this is Mkan…"): two of its
 * sentences are each clearly in a different language, or one sentence carries a second language with real weight.
 * One English noun in a Kinyarwanda sentence is a loan word, not a mix. `ignore`: home titles and names to
 * strip first (a title is in whatever language the broker wrote it).
 */
export function mixedLanguage(text: string, ignore: readonly (string | null | undefined)[] = []): boolean {
  let t = text;
  for (const i of ignore) if (i && i.trim().length > 2) t = t.split(i).join(" ");
  const seen = new Set<Lang>();
  for (const seg of t.split(/(?<=[.!?؟…])\s+|\n+/)) {
    const s = langScores(seg);
    const top = [...LANGS].sort((x, y) => s[y] - s[x])[0]!;
    if (s[top] >= 2) seen.add(top);
    if (detectLang(seg, null).mixed) return true;
  }
  return seen.size >= 2;
}

// ── numbers and the guard ────────────────────────────────────────────────────

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const ascii = (s: string) => s.replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));
const NUM = /\d[\d,]*(?:\.\d+)?/g;

/** Every number in the facts and the chat lines, as plain digits ("150,000" → "150000"; "150k" also gives "150000"). */
export function allowedNumbersIn(...sources: unknown[]): Set<string> {
  const out = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === "number") out.add(String(v));
    else if (typeof v === "string") {
      for (const m of ascii(v).matchAll(/(\d[\d,]*(?:\.\d+)?)(\s?k\b)?/gi)) {
        const n = m[1]!.replace(/,/g, "");
        out.add(n);
        if (m[2]) out.add(String(Math.round(Number(n) * 1000)));
      }
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  sources.forEach(walk);
  for (let i = 0; i <= 9; i++) out.add(String(i));
  return out;
}

const LINK_RE = /https?:\/\/|www\.|wa\.me|@[a-z0-9_.]{3,}|\b\+?\d[\d\s-]{8,}\d\b/i;
const OLD_STYLE_RE = /#\s?\d{3,}|\b(?:cards?|cartes?|kadi)\b|\beach (?:listing|home|property)\b|\bhere (?:are|is) (?:the |some |your )?(?:\d+ )?(?:homes?|listings?|options)\b|\bi found \d+\b/i;
const SELF_ID_RE = /\b(?:i(?:'m| am)|this is)\s+(?:an?\s+|the\s+|mkan['’]s\s+)?(?:virtual\s+|ai\s+)*(?:assistant|ai|bot|chatbot)\b|\bas an ai\b/i;
const PERSON_PROMISE_RE = /\b(?:someone|a person|an agent|our team)\s+(?:will|is going to)\s+(?:call|reply|get back|contact|reach)\b/i;
const CLAIMS_FREE_RE = /\b(?:is|it'?s|are|still)\s+(?:still\s+|now\s+)?(?:available|free|vacant)\b|\best\s+(?:toujours\s+)?disponible\b|\birahari\b|متاح/i;

export interface NoticeContext {
  lang: Lang;
  /** The tenant's first name, when known. */
  firstName?: string | null;
  /** The tenant's last message. */
  lastMessage?: string | null;
  /** Every line Mkan already sent in this chat, oldest first. */
  sent: readonly string[];
  /** Another wording to try (followUp, softClose); defaults to the number of lines already sent. */
  variant?: number;
}

export interface NoticeFacts extends PhraseFacts {
  /** Any other fact the notice may state (price, bedrooms…): its numbers are allowed. */
  extra?: Record<string, string | number | null | undefined>;
  /** A broker confirmed the home is free (the notice may say so). */
  confirmed?: boolean;
}

export type NoticeGuard = { ok: true; text: string } | { ok: false; reason: string };

const MAX_LEN = 320;
/** WhatsApp lines at most (2026-11-30: one or two, like a person texting). */
export const MAX_LINES = 2;
/** What the prompt asks for; MAX_LEN stays the hard guard. */
export const TARGET_LEN = 220;

/** The model's notice, or why it cannot go out. Facts are the only source of numbers. */
export function guardNotice(raw: string, facts: NoticeFacts, ctx: NoticeContext): NoticeGuard {
  const text = raw.replace(/^["“«]+|["”»]+$/g, "").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) return { ok: false, reason: "empty" };
  if (text.length > MAX_LEN) return { ok: false, reason: "too long" };
  if (text.split("\n").filter(Boolean).length > MAX_LINES) return { ok: false, reason: "more than two lines" };
  if (text.includes("[[") || /^\s*(?:note|message)\s*:/im.test(text)) return { ok: false, reason: "notes, not a message" };
  const plain = ascii(text);
  const allowed = allowedNumbersIn(facts, ctx.firstName);
  for (const m of plain.matchAll(/(\d[\d,]*(?:\.\d+)?)(\s?k\b)?/gi)) {
    const v = m[1]!.replace(/,/g, "");
    const thousand = m[2] ? String(Math.round(Number(v) * 1000)) : null;
    if (!allowed.has(v) && !(thousand && allowed.has(thousand))) return { ok: false, reason: `number ${m[0].trim()} is not in the facts` };
  }
  if (LINK_RE.test(plain)) return { ok: false, reason: "link or phone number" };
  if (FILLER_RE.test(plain)) return { ok: false, reason: "filler wording" };
  if (OLD_STYLE_RE.test(plain)) return { ok: false, reason: "form-letter wording" };
  if (SELF_ID_RE.test(plain)) return { ok: false, reason: "describes itself" };
  if (PERSON_PROMISE_RE.test(plain)) return { ok: false, reason: "promises a person" };
  if (!facts.confirmed && CLAIMS_FREE_RE.test(plain)) return { ok: false, reason: "claims a home is free with no broker yes" };
  if (/[؀-ۿ]/.test(text) !== (ctx.lang === "ar")) return { ok: false, reason: "wrong script" };
  if (mixedLanguage(text, [facts.home, facts.nextHome, facts.when, ...(facts.slots ?? [])])) return { ok: false, reason: "two languages in one message" };
  const read = detectLang(text, null);
  if (!read.neutral && read.lang !== ctx.lang) return { ok: false, reason: `written in ${LANG_NAMES[read.lang]}, not ${LANG_NAMES[ctx.lang]}` };
  if (isRepeat(text, ctx.sent)) return { ok: false, reason: "repeats the chat" };
  return { ok: true, text };
}

// ── the prompt ───────────────────────────────────────────────────────────────

const PURPOSE: Record<PhraseKind, string> = {
  brokerPending: "The broker has not answered yet about this home. Say you are still waiting and will tell them as soon as you hear. Do not say it is available.",
  homeTaken: "This home was just taken. Say so with regret; if a next-best home is in the facts, offer to see it, otherwise offer to look for another.",
  followUp: "The tenant went quiet after you sent homes. Ask lightly whether any fit or whether to keep looking. One short question.",
  softClose: "The tenant is not answering. Close warmly with no pressure, and say they can write any time.",
  slotOffer: "Offer the viewing times in the facts for this home and ask which suits them.",
  bookingConfirmed: "The viewing is booked. Confirm the home and the time from the facts; the broker meets them there.",
  reminderDay: "Remind them the viewing is tomorrow, with the home and time from the facts; ask if it is still good.",
  reminder2h: "Remind them the viewing is in about two hours, with the home and time from the facts. The broker meets them there; never say that Mkan or anyone from Mkan will be there.",
  error: "Apologise briefly for a slip on your side and ask them to send that again.",
  stopConfirm: "Confirm you will not message them again; START brings Mkan back.",
  freeViewing: "Say that seeing a home with Mkan costs the tenant nothing and the broker meets them there.",
};

/** Kinds the model never writes: they carry a fixed meaning or a command word, so they stay as the phrasebook has them. */
export const DETERMINISTIC_KINDS: ReadonlySet<PhraseKind> = new Set<PhraseKind>(["error", "stopConfirm", "freeViewing"]);

export function buildVoicePrompt(kind: PhraseKind, facts: NoticeFacts, ctx: NoticeContext, plain: string): { system: string; user: string } {
  const language = LANG_NAMES[ctx.lang];
  const system = [
    `You write one short WhatsApp message as Mkan, a Kigali rental agency. Write it in ${language} only: natural, local, the way a friendly Kigali agent texts.`,
    `1 or 2 short lines, about ${TARGET_LEN} characters (never more than 300). Mirror the tenant's tone: relaxed if they are relaxed, brief if they are brief. Speak as \"we\"/\"I\"; never say you are an assistant, an AI or a bot.`,
    ctx.sent.length === 0
      ? "This is the first message of the chat: one warm greeting in their language is fine, then the point."
      : "This chat is already going: no greeting and no opener (no \"Hi\", no \"Hello\", no thanks for waiting), go straight to the point.",
    "Name a home by its name and K-code from the facts, never as \"#1234\" and never as a \"card\". No links, no phone numbers, no emoji spam (at most one), no sign-off, no summary of what you already said. Never write filler: no \"great question\", \"I'd be happy to\", \"feel free\", \"don't hesitate\", \"certainly!\" (in French no \"n'hésitez pas\", \"avec plaisir\", \"bien sûr !\"). If you ask, ask ONE short question, with a guess of what they want when you can.",
    "Numbers, prices, times and availability come ONLY from the facts. Never invent one. Never promise that a person will call or reply.",
    "Never repeat a sentence from alreadySent. Do not copy the plain version word for word; it only shows the meaning.",
    "Reply with the message text only.",
  ].join("\n");
  const user = JSON.stringify({
    purpose: PURPOSE[kind],
    facts: { home: facts.home, ref: facts.ref, nextHome: facts.nextHome, nextRef: facts.nextRef, when: facts.when, slots: facts.slots, ...facts.extra, brokerConfirmedFree: !!facts.confirmed },
    tenantFirstName: ctx.firstName ?? null,
    tenantLastMessage: (ctx.lastMessage ?? "").slice(0, 300),
    alreadySent: ctx.sent.slice(-6).map((s) => s.slice(0, 200)),
    plainVersion: plain,
  });
  return { system, user };
}

/** Which phrasebook wording to use: the first one the chat has not already heard, else the next in turn. */
export function pickVariant(kind: PhraseKind, render: (variant: number) => string, ctx: Pick<NoticeContext, "sent" | "variant">): number {
  const n = phraseVariants(kind);
  const start = ctx.variant ?? 0;
  for (let i = 0; i < n; i++) if (!isRepeat(render((start + i) % n), ctx.sent)) return (start + i) % n;
  return start % n;
}
