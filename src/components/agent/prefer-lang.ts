import "server-only";

import { addressesOf, mutateState, readState } from "./wa-state";
import { isLang, type Lang } from "./language";
import { isLangPref, noteWords, resolveLang, type LangPref } from "./prefer-lang-pure";

/**
 * Who prefers which language (2026-11-29). WhatsApp: WaState `lang:<address>`, written under every address of
 * the person (phone and @lid, paired by wa-state.ts addressesOf) so the two never disagree. Web: the task's
 * existing `locale` field — nothing new is stored. Rules: prefer-lang-pure.ts. Every read and write is best
 * effort: a failure leaves the chat in the language its words say.
 */

const key = (address: string) => `lang:${address}`;

type Whom = string | { locale?: string | null } | null | undefined;

async function readPref(address: string): Promise<LangPref | null> {
  for (const a of await addressesOf(address).catch(() => [address])) {
    const v = await readState<unknown>(key(a), null).catch(() => null);
    if (isLangPref(v)) return v;
  }
  return null;
}

/** The person's preferred language: a WhatsApp address (phone or @lid) or a web task / profile with a `locale`. Null when none is known. */
export async function preferredLang(who: Whom): Promise<Lang | null> {
  if (!who) return null;
  if (typeof who === "object") return isLang(who.locale) ? who.locale : null;
  return (await readPref(who))?.lang ?? null;
}

/** Take the person's own words into account; returns the language to answer in now. Call once per inbound message. `locale`: the chat's own, the last resort when nothing is stored and the words say nothing. */
export async function notePersonWords(address: string, text: string, locale?: string | null): Promise<Lang> {
  try {
    const prev = await readPref(address);
    const next = noteWords(prev, text);
    if (next && next !== prev) for (const a of await addressesOf(address)) await mutateState<unknown>(key(a), null, () => next);
    return resolveLang({ pref: next ?? prev, text, locale });
  } catch {
    return resolveLang({ text, locale });
  }
}

/** The language for a reply, without writing anything: stored preference, else the text, else the task's locale, else English. */
export async function langFor(opts: { address?: string | null; task?: { locale?: string | null } | null; text?: string | null }): Promise<Lang> {
  const stored = opts.address ? await readPref(opts.address).catch(() => null) : null;
  return resolveLang({ pref: stored, text: opts.text, locale: opts.task?.locale });
}
