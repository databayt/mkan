import "server-only";

import { AGENT_MODEL, canSpend, claudeClient, noteFailure, recordSpend } from "./claude";
import { canTalk } from "./language";
import { phrase, type PhraseKind } from "./phrasebook-pure";
import { buildVoicePrompt, DETERMINISTIC_KINDS, guardNotice, pickVariant, type NoticeContext, type NoticeFacts } from "./voice-pure";

/**
 * Human notices (2026-11-29). The fixed lines Mkan sends on its own (broker still silent, a home taken,
 * a follow-up, a soft close, reminders) used to read like forms. `writeNotice` asks Claude Haiku 5.5 to
 * write the line in the person's language from the chat's context, then runs a guard: numbers only from the
 * facts, no links, no form-letter wording, the right language and script, one language, no repeated sentence.
 * Anything wrong — model off, over budget, slower than 4 s, a failed guard, a failed call — sends the
 * phrasebook line instead, never silence and never a guess. Spend lane: "agent-voice" (inside the agent cap).
 */

export const VOICE_TIMEOUT_MS = 4_000;
export type NoticeSource = "claude" | "phrasebook";
export interface Notice {
  text: string;
  source: NoticeSource;
  /** Why the phrasebook line was used (model off, over budget, slow, guard: …). */
  why?: string;
}

/** The test seam: the model call, replaceable. */
export interface VoiceDeps {
  generate?: (system: string, user: string, timeoutMs: number) => Promise<string | null>;
  allowed?: () => Promise<boolean>;
}

async function generate(system: string, user: string, timeoutMs: number): Promise<string | null> {
  const client = claudeClient();
  if (!client) return null;
  try {
    const res = await client.messages.create(
      {
        model: AGENT_MODEL,
        max_tokens: 220,
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: user }],
        // No thinking: it runs past the budget (see writer.ts).
        thinking: { type: "disabled" },
        output_config: { effort: "low" },
      },
      { timeout: timeoutMs },
    );
    void recordSpend("agent-voice", res.usage);
    if (res.stop_reason === "refusal") return null;
    return res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim() || null;
  } catch (err) {
    await noteFailure(err);
    console.warn(`[agent] voice failed — phrasebook: ${(err as Error).message}`);
    return null;
  }
}

const slow = <T,>(p: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([p, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);

export async function writeNotice(kind: PhraseKind, facts: NoticeFacts, ctx: NoticeContext, deps: VoiceDeps = {}): Promise<Notice> {
  const variant = pickVariant(kind, (v) => phrase(kind, ctx.lang, facts, v), ctx);
  const fallback = phrase(kind, ctx.lang, facts, variant);
  const plain = (why: string): Notice => ({ text: fallback, source: "phrasebook", why });
  if (DETERMINISTIC_KINDS.has(kind)) return plain("fixed notice");
  if (process.env.AGENT_VOICE === "off") return plain("voice off");
  if (!canTalk(ctx.lang)) return plain("language");
  try {
    if (!(await (deps.allowed ?? canSpend)())) return plain("model off or over budget");
    const { system, user } = buildVoicePrompt(kind, facts, ctx, fallback);
    const raw = await slow((deps.generate ?? generate)(system, user, VOICE_TIMEOUT_MS), VOICE_TIMEOUT_MS);
    if (!raw) return plain("no answer in time");
    const guarded = guardNotice(raw, facts, ctx);
    return guarded.ok ? { text: guarded.text, source: "claude" } : plain(`guard: ${guarded.reason}`);
  } catch (err) {
    return plain(`error: ${(err as Error).message}`);
  }
}
