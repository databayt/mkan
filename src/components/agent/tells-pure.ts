/**
 * The machine tells (Track E, 2026-12-09): what makes a WhatsApp line read as a bot. Pure; the unit test runs it over
 * every tenant-facing and broker-facing string builder, and `guardDriverText` runs it on what the model wrote, so a
 * tell is dropped before a person reads it.
 *
 * A tell is: a K-code the tenant never used, a numbered menu ("reply 1 / 2"), a bullet list, a heading or bold,
 * more than two emoji, more than ~300 characters, or a message that talks about itself ("I'm an assistant").
 */

/** The longest message the line sends as one bubble; a deal sheet is the one exemption (it names its own limit). */
export const MAX_CHARS = 300;
export const MAX_EMOJI = 2;

const K_CODE = /\bK[-\s#]?(\d{3,6})\b/gi;
const MENU = /^\s*\d{1,2}\s*[.)\]:]\s+\S|\breply\s+(?:with\s+)?\*?[12]\*?\b|\bsend\s+\*?[12]\*?\s+(?:if|and|to)\b|\brepondez\s+\*?[12]\*?\b|\bsubiza\s+\*?[12]\*?\b|\bjibu\s+\*?[12]\*?\b|\bohereza\s+\*?[12]\*?\b|أرسل\s+\*?[12]\*?(?:\s|$)|\b[12]\s*=\s*\p{L}/imu;
const BULLET = /^\s*(?:[-•*▪●◦·]|–|—)\s+\S/m;
const HEADING = /^\s*#{1,6}\s|\*\*[^*\n]+\*\*|(?:^|\s)\*[^*\n]{2,}\*(?=\s|$|[.,:;!?])/m;
const SELF =
  /\bas an? (?:ai|assistant|bot|language model)\b|\bi(?:'m| am) (?:an? |your |the )?(?:ai|bot|virtual|assistant|chatbot|automated)\b|\bmkan(?:'s)? (?:virtual |ai |chat )?(?:assistant|bot)\b|\b(?:chatbot|chat bot|language model)\b|\bi can help you with\b|\bhow can i (?:help|assist)\b|\bi(?:'m| am) here to help\b|\bj['’]suis un (?:bot|assistant)\b|\bje suis (?:un |une )?(?:ia|bot|assistant)\b|\bassistant (?:de|virtuel)\b|\bni umufasha wa\b|\bmsaidizi wa\b|\bمساعد (?:مكان|افتراضي)\b|\bأنا (?:بوت|روبوت)\b|\bchatbot\b/iu;
const FILLER_OPENERS = /^\s*(?:hello and welcome|welcome to mkan|dear (?:customer|client|user))\b/i;

/** Emoji count, counting a ZWJ sequence or a flag as one. */
export function emojiCount(text: string): number {
  return (text.replace(/‍\p{Extended_Pictographic}/gu, "").match(/\p{Extended_Pictographic}/gu) ?? []).length;
}

export interface TellsOpts {
  /** What the other side wrote: a K-code they used may be echoed back. */
  echoed?: readonly string[];
  /** Everything this side already sent in the chat: a question asked again is a tell ("repeat-question"). */
  earlier?: readonly string[];
  /** Override the length cap (a deal sheet, a first broker introduction). */
  maxChars?: number;
}

const kCodes = (text: string): string[] => [...text.matchAll(K_CODE)].map((m) => m[1]!);

const questionsOf = (text: string): string[] =>
  (text.replace(/https?:\/\/\S+/g, " ").match(/[^.!?؟\n]+[?؟]/g) ?? []).map((q) => q.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim()).filter((q) => q.split(" ").length >= 3);

/** The same question again, word for word or nearly (80% of its words): asked twice in one chat. */
export function repeatsQuestion(text: string, earlier: readonly string[]): boolean {
  const mine = questionsOf(text);
  if (!mine.length) return false;
  const before = earlier.flatMap(questionsOf);
  return mine.some((q) => {
    const a = new Set(q.split(" "));
    return before.some((b) => {
      const c = new Set(b.split(" "));
      const both = [...a].filter((w) => c.has(w)).length;
      return both / Math.max(a.size, c.size) >= 0.8;
    });
  });
}

/** Every tell in `text`, by name; empty means it reads like a person. */
export function findTells(text: string, opts: TellsOpts = {}): string[] {
  const tells: string[] = [];
  const heard = new Set((opts.echoed ?? []).flatMap((t) => kCodes(t)));
  if (kCodes(text).some((c) => !heard.has(c))) tells.push("k-code");
  if (MENU.test(text)) tells.push("menu");
  if (BULLET.test(text)) tells.push("bullet");
  if (HEADING.test(text)) tells.push("heading");
  if (emojiCount(text) > MAX_EMOJI) tells.push("emoji");
  if (text.length > (opts.maxChars ?? MAX_CHARS)) tells.push("long");
  if (SELF.test(text)) tells.push("self-reference");
  if (FILLER_OPENERS.test(text)) tells.push("filler");
  if (opts.earlier?.length && repeatsQuestion(text, opts.earlier)) tells.push("repeat-question");
  return tells;
}

export const hasTells = (text: string, opts: TellsOpts = {}): boolean => findTells(text, opts).length > 0;
