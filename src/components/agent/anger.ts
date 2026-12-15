import "server-only";

import { kigaliDay, phoneKey, repNumber } from "../../../scripts/wa/outbox-pure";
import { ANGER_WORDS, readAnger, type Anger } from "./anger-pure";
import { readState, writeState } from "./wa-state";
import { postSlackCard } from "./whatsapp";

/** `angry:<tenant|broker>:<digits>:<Kigali day>` — one row a person a day: score-load.ts counts the people. */
export const ANGRY_PREFIX = "angry:";

/**
 * An unhappy message goes to a person at once, one card a person a day, so nobody is left angry at a machine. Never throws,
 * and never answers: the chat goes on as it was.
 */
export async function noteAnger(who: "tenant" | "broker", phone: string | null | undefined, text: string, now = new Date()): Promise<Anger | null> {
  const kind = readAnger(text);
  const digits = phoneKey(phone ?? "");
  if (!kind || !digits || digits === repNumber()) return kind;
  try {
    const key = `${ANGRY_PREFIX}${who}:${digits}:${kigaliDay(now)}`;
    if ((await readState<{ at?: string }>(key, {})).at) return kind;
    await writeState(key, { at: now.toISOString(), kind });
    await postSlackCard(`😟 *A ${who} ${ANGER_WORDS[kind]}* · <https://wa.me/${digits}|open the chat>\n> ${text.slice(0, 300).replace(/\n/g, "\n> ")}`);
  } catch (err) {
    console.warn(`[agent] anger note: ${(err as Error).message}`);
  }
  return kind;
}
