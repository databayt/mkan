import "server-only";

/**
 * A call to the Mkan line becomes a chat message (2026-11-30). The webhook hands every "call" event here; the rules
 * are call-nudge-pure.ts. The line is the owner's own phone: nothing here rejects or answers the call — it keeps ringing.
 *
 * WaState rows:
 *   call-nudge:<phone>  the once-a-day claim (takeLease, 24 h) — atomic, so the offer and the timeout of one call,
 *                       or two containers, never both send
 *   call-acc:<callId>   a person answered this call — the waiting offer stays silent
 *   call-log:<callId>   {kind:"call_nudge", phone, at, lang, status, isVideo} — /monetize counts "calls → chat" from
 *                       these rows (key prefix "call-log:", value.kind "call_nudge"); a skipped call is logged with
 *                       kind "call_skip" and a `why`
 * and, when the caller already has a chat task, one AgentEvent of kind "call_nudge" on it (best effort).
 */
import { db } from "@/lib/db";
import { sendText } from "@/lib/whatsapp/evolution";
import { phoneKey } from "../../../scripts/wa/outbox-pure";
import { isPersonal } from "./personal";
import { testPhones } from "./broker-sends";
import { preferredLang } from "./prefer-lang";
import { kindKey } from "./contact-kind-pure";
import { phoneOfLid, readState, takeLease, releaseLease } from "./wa-state";
import { recordSent } from "./wa-tenant";
import type { Sent } from "../../../scripts/wa/tenant-pure";
import {
  callAnsweredKey, callLogKey, CALL_NUDGE_KIND, lidOfJid, nudgeKey, nudgeText, nudgeVerdict, NUDGE_GAP_MS, OFFER_WAIT_MS, phoneOfJid, stepFor,
  type CallEvent, type NudgeFacts,
} from "./call-nudge-pure";

/** The line's own number — a call "from" it is never a caller. */
const LINE_PHONE = "250780984777";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function log(callId: string, value: Record<string, unknown>): Promise<void> {
  await db.waState.createMany({ data: [{ key: callLogKey(callId), value: { at: new Date().toISOString(), ...value } as never }], skipDuplicates: true }).catch(() => {});
}

async function caller(e: CallEvent): Promise<string | null> {
  const direct = phoneOfJid(e.from) ?? (e.chatId ? phoneOfJid(e.chatId) : null);
  if (direct) return direct;
  const lid = lidOfJid(e.from) ?? (e.chatId ? lidOfJid(e.chatId) : null);
  return lid ? phoneOfLid(lid).catch(() => null) : null;
}

async function facts(phone: string, callId: string, isBroker: (p: string) => Promise<boolean>, now: number): Promise<NudgeFacts> {
  const [tests, stopped, personal, broker, answered, nudge, kindRow, sent] = await Promise.all([
    testPhones().catch(() => new Set<string>()),
    readState<string[]>("tenant-stop", []).catch(() => [] as string[]),
    isPersonal(phone).catch(() => false),
    isBroker(phone).catch(() => false),
    db.waState.findUnique({ where: { key: callAnsweredKey(callId) }, select: { key: true } }).catch(() => null),
    db.waState.findUnique({ where: { key: nudgeKey(phone) }, select: { value: true } }).catch(() => null),
    db.waState.findUnique({ where: { key: kindKey(phone) }, select: { value: true } }).catch(() => null),
    readState<Sent>("tenant-sent", []).catch(() => [] as Sent),
  ]);
  const until = Date.parse(String((nudge?.value as { until?: string } | null)?.until ?? ""));
  const lastSent = sent.filter((s) => phoneKey(s.phone) === phone).map((s) => Date.parse(s.at)).filter(Number.isFinite);
  return {
    phone,
    own: new Set([LINE_PHONE, ...tests]),
    blocked: personal || broker || stopped.map(phoneKey).includes(phone),
    kind: (kindRow?.value as { kind?: string } | null)?.kind ?? null,
    // The claim's "until" is now + 24 h when it was taken; a past "until" is no claim.
    lastNudgeAt: Number.isFinite(until) && until > now ? until - NUDGE_GAP_MS : null,
    lastSentAt: lastSent.length ? Math.max(...lastSent) : null,
    answered: !!answered,
    now,
  };
}

/** Handle one call event. Never throws past the caller's catch; sends at most one message. */
export async function handleCall(e: CallEvent, isBroker: (phone: string) => Promise<boolean>): Promise<void> {
  const step = stepFor(e, Date.now());
  if (step === "ignore") return;
  if (step === "mark-answered") {
    await db.waState.createMany({ data: [{ key: callAnsweredKey(e.id), value: { at: new Date().toISOString() } }], skipDuplicates: true });
    return;
  }
  // A ring: give the owner time to pick up; an "accept" in the meantime stops the nudge. A timeout / reject follows
  // for a missed call and finds the claim free (or taken by this one — one per caller).
  if (step === "wait") await sleep(OFFER_WAIT_MS);

  const phone = await caller(e);
  if (!phone) return void (await log(e.id, { kind: "call_skip", why: "no-phone", status: e.status }));
  const verdict = nudgeVerdict(await facts(phone, e.id, isBroker, Date.now()));
  if (!verdict.send) return void (await log(e.id, { kind: "call_skip", why: verdict.why, status: e.status }));

  const owner = await takeLease(nudgeKey(phone), NUDGE_GAP_MS);
  if (!owner) return void (await log(e.id, { kind: "call_skip", why: "deduped", status: e.status }));

  const lang = await preferredLang(phone).catch(() => null);
  const text = nudgeText(lang, phone);
  try {
    await recordSent(phone, undefined, text);
    const out = await sendText(phone, text);
    await recordSent(phone, out?.key?.id, text);
  } catch (err) {
    await releaseLease(nudgeKey(phone), owner).catch(() => {}); // not sent: the next missed call may try again
    throw err;
  }
  await log(e.id, { kind: CALL_NUDGE_KIND, phone, lang: lang ?? "guess", status: e.status, isVideo: e.isVideo });
  await onTask(phone, e, lang);
}

/** One AgentEvent on the caller's latest chat, when there is one — the funnel counts events by kind. Best effort. */
async function onTask(phone: string, e: CallEvent, lang: string | null): Promise<void> {
  try {
    const task = await db.agentTask.findFirst({ where: { profile: { waPhone: `+${phone}` } }, orderBy: { updatedAt: "desc" }, select: { id: true } });
    if (!task) return;
    const last = await db.agentEvent.aggregate({ where: { taskId: task.id }, _max: { seq: true } });
    await db.agentEvent.create({ data: { taskId: task.id, seq: (last._max.seq ?? 0) + 1, kind: CALL_NUDGE_KIND, status: "done", payload: { callId: e.id, status: e.status, isVideo: e.isVideo, lang } } });
  } catch {
    /* the WaState row is the record */
  }
}
