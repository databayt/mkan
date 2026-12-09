import "server-only";

/**
 * The tenant's viewing time on the relay path (pick-time-pure.ts): asked at the pick, kept on the
 * broker request, named in the broker's ask, and — when the broker says yes to it — booked at once by
 * viewing-loop.ts (no one-tap decision any more, databayt/mkan#128). Nothing here swaps a number, and nothing
 * waits for the tenant: the broker is asked whether or not they answer.
 */
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { openViewingAsk, readViewingAsk, viewingAskKey } from "./deal";
import { pickDecisionKey, pickTimeQuestion, readPickTime, type PickDecision, type PickTime } from "./pick-time-pure";
import { viewingMarker } from "./viewing-decision";
import { readState, writeState } from "./wa-state";

type Lang = Parameters<typeof pickTimeQuestion>[0];

/** The check outcomes that leave a pick waiting on a broker (or a person): the ones worth a time. */
export const PICK_WAITS = ["asked", "slow", "already", "handed"] as const;
export const pickWaits = (outcome: string | null | undefined): boolean => (PICK_WAITS as readonly string[]).includes(outcome ?? "");

/**
 * Open the viewing ask for a home just picked and return the question to add to the reply. Null when a
 * time is already on the table or with a broker (the one row per number is never overwritten then).
 */
export async function askTimeAtPick(tenant: string, taskId: string, listingId: number, lang: Lang): Promise<string | null> {
  const cur = await readViewingAsk(tenant);
  if (cur) {
    const same = cur.taskId === taskId && cur.listingId === listingId;
    if (cur.offered || cur.proposedAt || (same && cur.wanted)) return null;
  }
  await openViewingAsk(tenant, taskId, listingId, { pick: true });
  return pickTimeQuestion(lang);
}

/** The times offered for a home just picked (the driver's slots) are that pick's time ask too. */
export async function markPickAsk(tenant: string, taskId: string, listingId: number): Promise<void> {
  const cur = await readViewingAsk(tenant);
  if (cur?.taskId === taskId && cur.listingId === listingId) await writeState(viewingAskKey(tenant), { ...cur, pick: true });
}

/** Keep the tenant's time on this chat's open requests for the home: the ask still to go out names it. */
export async function keepPickTime(taskId: string, listingId: number, at: Date): Promise<number> {
  const rows = await db.brokerRequest.findMany({ where: { taskId, listingId, status: "PENDING" }, select: { id: true, need: true } });
  await Promise.all(rows.map((r) => db.brokerRequest.update({ where: { id: r.id }, data: { need: { ...((r.need as object | null) ?? {}), wantedAt: at.toISOString() } as Prisma.InputJsonValue } })));
  return rows.length;
}

/** The ask that named the time really went out (wa-outbox.ts): the broker's yes now answers the time too. */
export async function markTimeCarried(requestIds: string[], at: Date): Promise<void> {
  const rows = await db.brokerRequest.findMany({ where: { id: { in: requestIds } }, select: { id: true, need: true } });
  await Promise.all(
    rows
      .filter((r) => readPickTime(r.need)?.at.getTime() === at.getTime())
      .map((r) => db.brokerRequest.update({ where: { id: r.id }, data: { need: { ...(r.need as object), carriedAt: at.toISOString() } as Prisma.InputJsonValue } })),
  );
}

/** The tenant's time on the request a broker just said yes to, with that broker's number. */
export async function pickTimeOnYes(taskId: string, listingId: number): Promise<(PickTime & { brokerPhone: string | null }) | null> {
  const row = await db.brokerRequest.findFirst({
    where: { taskId, listingId, status: "AVAILABLE", visitId: null },
    orderBy: { createdAt: "desc" },
    select: { need: true, broker: { select: { phoneNumber: true } } },
  });
  const time = row ? readPickTime(row.need) : null;
  return time ? { ...time, brokerPhone: row!.broker.phoneNumber } : null;
}

export async function readPickDecision(taskId: string, listingId: number): Promise<PickDecision | null> {
  return readState<PickDecision | null>(pickDecisionKey(taskId, listingId), null).catch(() => null);
}

/**
 * Legacy: withdraws a one-tap Yes / No still open from before the line booked by itself, so it can never book on a stale
 * time. Nothing opens one now; broker.ts still calls this when a home is taken.
 */
export async function withdrawPickDecision(taskId: string, listingId: number, why: string): Promise<boolean> {
  if (!(await readPickDecision(taskId, listingId))) return false;
  const { decisionKey } = await import("@/lib/monetize/actions");
  const open = await db.sprintPrompt.findMany({ where: { status: "blocked", text: { startsWith: viewingMarker(taskId, listingId) } }, select: { id: true } });
  for (const p of open) {
    const row = await db.waState.findUnique({ where: { key: decisionKey(p.id) }, select: { value: true } });
    const cur = row?.value as { decision?: string; consumedAt?: string } | null;
    if (cur?.decision || cur?.consumedAt) continue;
    await db.waState.deleteMany({ where: { key: decisionKey(p.id) } });
    await db.sprintPrompt.update({ where: { id: p.id }, data: { status: "skipped", result: `Withdrawn: ${why}.` } });
  }
  await db.waState.deleteMany({ where: { key: pickDecisionKey(taskId, listingId) } });
  return true;
}

