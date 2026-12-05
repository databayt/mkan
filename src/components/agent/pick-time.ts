import "server-only";

/**
 * The tenant's viewing time on the relay path (pick-time-pure.ts): asked at the pick, kept on the
 * broker request, named in the broker's ask, and — when the broker says yes to it — one Yes / No
 * booking on /monetize. Nothing here swaps a number, and nothing waits for the tenant: the broker
 * is asked whether or not they answer.
 */
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { agreementOf, offerViewingDecision, openViewingAsk, readViewingAsk, viewingAskKey } from "./deal";
import { viewingLabel } from "./deal-pure";
import { pickDecisionKey, pickPendingBrokerLine, pickTimeQuestion, readPickTime, type PickDecision, type PickTime } from "./pick-time-pure";
import type { ShortlistItem } from "./types";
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

/**
 * The one Yes / No on /monetize for a time the broker said yes to. False when it cannot be placed (no
 * open sprint): the caller then does what it did before.
 */
export async function offerPickBooking(v: { taskId: string; listingId: number; at: Date; tenant: string; lang: string; brokerPhone: string }): Promise<boolean> {
  const [links, task] = await Promise.all([
    db.listingBroker.findMany({ where: { listingId: v.listingId, user: { phoneNumber: { in: [v.brokerPhone, `+${v.brokerPhone.replace(/\D/g, "")}`, v.brokerPhone.replace(/\D/g, "")] } } }, select: { broker: { select: { sharePct: true, shareFlatRwf: true } } } }),
    db.agentTask.findUnique({ where: { id: v.taskId }, select: { shortlist: true } }),
  ]);
  const cost = ((task?.shortlist as ShortlistItem[] | null) ?? []).find((s) => s.id === v.listingId)?.cost ?? null;
  const agreed = links.map((l) => agreementOf(l.broker)).find((a) => a != null) ?? null;
  const ask = { taskId: v.taskId, listingId: v.listingId, at: new Date().toISOString() };
  const placed = await offerViewingDecision(ask, v.at, agreed, cost?.period === "month" ? Math.round(cost.headline) : null, { brokerSaidYes: true }).catch((err) => {
    console.warn(`[agent] pick decision: ${(err as Error).message}`);
    return false;
  });
  if (!placed) return false;
  await writeState(pickDecisionKey(v.taskId, v.listingId), { at: v.at.toISOString(), brokerPhone: v.brokerPhone, tenant: v.tenant, lang: v.lang } satisfies PickDecision);
  await writeState(viewingAskKey(v.tenant), { ...ask, pick: true, proposedAt: v.at.toISOString() });
  return true;
}

export async function readPickDecision(taskId: string, listingId: number): Promise<PickDecision | null> {
  return readState<PickDecision | null>(pickDecisionKey(taskId, listingId), null).catch(() => null);
}

/** The time moved or the home went: an unanswered Yes for it must not book anything. */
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

export const pendingBrokerText = (lang: string | null | undefined, at: Date) => pickPendingBrokerLine(lang, viewingLabel(at, "en"), viewingLabel(at, "rw"), viewingLabel(at, "fr"));
