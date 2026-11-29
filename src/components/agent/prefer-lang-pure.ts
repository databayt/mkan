/**
 * A person's preferred language, from their own words (2026-11-29) — pure, no db.
 *
 * Until now each message was detected alone, so a Kinyarwanda tenant who wrote "ok" or "Kimironko" got
 * an English reply and the chat flipped. The preference is a small state kept per person (prefer-lang.ts):
 *
 *   - set from the first message that carries language evidence;
 *   - an explicit ask ("speak English", "mvugishe Ikinyarwanda", "en français", "kwa Kiswahili", "بالعربي")
 *     switches at once and pins the choice (it then takes three clear messages in another language to move it);
 *   - otherwise it moves only on 2 consecutive messages in another language; K-codes, numbers, "ok", area
 *     names, URLs and emoji carry no evidence and are skipped without breaking the count;
 *   - a message that mixes languages never counts as evidence against the current one (a loan word is not a switch).
 */
import { asksLanguage, detectLang, isLang, type Lang } from "./language";

export interface LangPref {
  lang: Lang;
  /** Another language seen in the last substantive message(s), not yet enough to switch. */
  pending?: { lang: Lang; n: number };
  /** The person asked for this language outright. */
  explicit?: boolean;
  at: string;
}

/** Messages in another language it takes to move a preference (3 once the person asked for one). */
export const SWITCH_AFTER = 2;
export const SWITCH_AFTER_EXPLICIT = 3;

export const isLangPref = (v: unknown): v is LangPref => !!v && typeof v === "object" && isLang((v as LangPref).lang);

/** The preference after one more message from the person. `next === prev` (same object) when nothing changed. */
export function noteWords(prev: LangPref | null | undefined, text: string, now = new Date()): LangPref | null {
  const at = now.toISOString();
  const asked = asksLanguage(text);
  if (asked) {
    if (prev && prev.lang === asked && prev.explicit && !prev.pending) return prev;
    return { lang: asked, explicit: true, at };
  }
  const read = detectLang(text, prev?.lang ?? null);
  if (read.neutral) return prev ?? null;
  if (!prev) return { lang: read.lang, at };
  if (read.lang === prev.lang) return prev.pending ? { lang: prev.lang, ...(prev.explicit ? { explicit: true } : {}), at: prev.at } : prev;
  if (read.mixed) return prev;
  const n = prev.pending?.lang === read.lang ? prev.pending.n + 1 : 1;
  if (n >= (prev.explicit ? SWITCH_AFTER_EXPLICIT : SWITCH_AFTER)) return { lang: read.lang, at };
  return { ...prev, pending: { lang: read.lang, n } };
}

/** The language to answer in: the stored preference, else what the text says, else the web locale, else English. */
export function resolveLang(opts: { pref?: LangPref | null; text?: string | null; locale?: string | null }): Lang {
  if (opts.pref && isLang(opts.pref.lang)) return opts.pref.lang;
  if (opts.text) {
    const read = detectLang(opts.text, null);
    if (!read.neutral) return read.lang;
  }
  return isLang(opts.locale) ? opts.locale : "en";
}
