import "server-only";

import { db } from "@/lib/db";
import { phoneKey } from "../../../scripts/wa/outbox-pure";
import { langFor } from "./prefer-lang";
import { phrase, type PhraseFacts, type PhraseKind } from "./phrasebook-pure";
import { toLang, type Lang } from "./language";
import type { NoticeFacts } from "./voice-pure";
import { writeNotice } from "./voice";
import type { AgentMessage } from "./types";
import { mutateState, readState } from "./wa-state";

/**
 * The one door every server-side tenant notice goes through (2026-11-29): the person's language (the stored
 * preference), the chat's own sent lines (so no sentence is said twice), then voice.ts writeNotice — Claude
 * Haiku writes it, a guard checks it, and the phrasebook line goes out when anything is off. Never throws:
 * a failure anywhere below is the phrasebook line.
 */

const linesKey = (phone: string) => `sent-lines:${phoneKey(phone)}`;
const KEEP_LINES = 8;

/** Remember one line Mkan sent this person (the last few, whole): the next notice is written knowing them. Best effort. */
export async function noteSentLine(phone: string, text: string): Promise<void> {
  const t = text.trim().slice(0, 700);
  if (!t || !phoneKey(phone)) return;
  await mutateState<string[]>(linesKey(phone), [], (list) => (list.at(-1) === t ? list : [...list, t].slice(-KEEP_LINES))).catch(() => {});
}

/** The lines Mkan already sent this person, oldest first: the chat's own replies (kept per number), the notices the outbox carried, and the chat's agent messages. */
export async function sentLinesFor(phone: string | null | undefined, taskId?: string | null): Promise<string[]> {
  const key = phone ? phoneKey(phone) : "";
  try {
    const [kept, rows, task] = await Promise.all([
      key ? readState<string[]>(linesKey(key), []).catch(() => [] as string[]) : Promise.resolve([] as string[]),
      key
        ? db.outboundMessage.findMany({ where: { kind: "TENANT_ALERT", to: { in: [key, `+${key}`] }, status: { not: "FAILED" } }, orderBy: { createdAt: "desc" }, take: 8, select: { body: true, createdAt: true } })
        : Promise.resolve([] as { body: string; createdAt: Date }[]),
      taskId ? db.agentTask.findUnique({ where: { id: taskId }, select: { messages: true } }) : Promise.resolve(null),
    ]);
    const said = ((task?.messages as unknown as AgentMessage[] | null) ?? [])
      .filter((m): m is Extract<AgentMessage, { role: "agent" }> => m.role === "agent")
      .map((m) => ("text" in m && typeof m.text === "string" ? m.text : ""))
      .filter(Boolean)
      .slice(-6);
    return [...said, ...rows.reverse().map((r) => r.body), ...kept];
  } catch {
    return [];
  }
}

export interface TenantNoticeOpts {
  /** The person's WhatsApp number (phone or lid): language and sent lines are read from it. */
  phone?: string | null;
  taskId?: string | null;
  /** The chat's own locale: the last resort when no language is stored for the person. */
  locale?: string | null;
  /** A language already known (the caller read it once for this message); else read from `phone`, else English. */
  lang?: Lang | null;
  firstName?: string | null;
  lastMessage?: string | null;
  /** Lines already in hand (a caller that read them); else read here. */
  sent?: readonly string[];
  variant?: number;
}

/** A notice for one tenant, in their language, never repeating the chat. */
export async function tenantNotice(kind: PhraseKind, facts: NoticeFacts, opts: TenantNoticeOpts = {}): Promise<string> {
  const lang = opts.lang ?? (await langFor({ address: opts.phone, task: { locale: opts.locale } }).catch(() => toLang(opts.locale)));
  try {
    const sent = opts.sent ?? (await sentLinesFor(opts.phone, opts.taskId));
    const res = await writeNotice(kind, facts, { lang, firstName: opts.firstName, lastMessage: opts.lastMessage, sent, variant: opts.variant });
    return res.text;
  } catch {
    return phrase(kind, lang, facts, opts.variant ?? 0);
  }
}

export type { PhraseFacts };
