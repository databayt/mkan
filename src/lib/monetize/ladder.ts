/**
 * Reads the ladder (ladder-pure.ts): real people's chats of the last 30 days, then everything those chats
 * did - broker asks and answers, named times, visits, deals. Read-only, and `db` is passed in (as
 * chat-funnel.ts does) so /monetize, the Sunday numbers and a terminal one-off share it. Nothing a reader
 * could name a person by leaves this file: task ids, home ids and stamps only.
 */
import { Prisma } from "@prisma/client";

import { KIGALI_LONG_TERMS } from "@/components/agent/cost";
import { MKAN_TERMS } from "@/components/agent/intro-pure";

import { E2E_SENDER_PREFIX } from "./e2e-fixture";
import { buildLadder, freeUntilFrom, type Ladder } from "./ladder-pure";
import { REAL_PERSON } from "./team";

type Db = (typeof import("@/lib/db"))["db"];

const DAY = 86_400_000;
const E2E_FIXTURE_SQL = Prisma.sql`(t."messages"::text LIKE ${`%"wa":"${E2E_SENDER_PREFIX}%`})`;
const date = (v: unknown): Date | null => {
  const d = new Date(String(v ?? ""));
  return Number.isNaN(d.getTime()) ? null : d;
};

/** The median monthly rent of the homes live on the broker path (the same band road-to-deal.ts and load.ts keep). */
async function typicalRent(db: Db): Promise<number | null> {
  const rows = await db.$queryRaw<{ live: number | null }[]>`
    SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY l."priceMonth")::float AS live
    FROM "Listing" l
    WHERE l."priceMonth" BETWEEN 60000 AND 15000000
      AND l."isPublished" = false AND l."lostAt" IS NULL AND l.source::text IN ('TIKTOK', 'WEB')`;
  return rows[0]?.live ?? null;
}

export async function loadLadder(db: Db, now = new Date()): Promise<Ladder> {
  const since = new Date(now.getTime() - 30 * DAY);
  const rows = await db.$queryRaw<{ taskId: string; personKey: string; firstAt: string; lastAt: string }[]>`
    SELECT t.id AS "taskId", COALESCE(t."profileId", t.id) AS "personKey", min(m->>'at') AS "firstAt", max(m->>'at') AS "lastAt"
    FROM "AgentTask" t LEFT JOIN "AgentProfile" p ON p.id = t."profileId"
    CROSS JOIN LATERAL jsonb_array_elements(t.messages) m
    WHERE t."updatedAt" >= ${since} AND m->>'role' = 'user' AND m->>'at' >= ${since.toISOString()} AND m->>'at' <= ${now.toISOString()}
      AND ${REAL_PERSON} AND NOT ${E2E_FIXTURE_SQL}
    GROUP BY t.id, "personKey"`;
  const tasks = rows.flatMap((r) => {
    const firstAt = date(r.firstAt);
    const lastAt = date(r.lastAt);
    return firstAt && lastAt ? [{ taskId: r.taskId, personKey: r.personKey, firstAt, lastAt }] : [];
  });
  const ids = tasks.map((t) => t.taskId);
  const [calls, requests, slots, visits, deals, rent] = await Promise.all([
    db.agentEvent.findMany({ where: { kind: "call_nudge", createdAt: { gte: since } }, select: { taskId: true, payload: true, createdAt: true } }),
    // Asks that really went out; a "joined" row is another broker's close, not a pick of ours.
    db.brokerRequest.findMany({ where: { taskId: { in: ids }, channel: { not: "joined" } }, select: { taskId: true, listingId: true, consentAt: true, status: true, respondedAt: true } }),
    db.agentEvent.findMany({ where: { taskId: { in: ids }, kind: "viewing_proposed" }, select: { taskId: true, payload: true, createdAt: true } }),
    db.listingVisit.findMany({ where: { taskId: { in: ids } }, select: { taskId: true, listingId: true, createdAt: true } }),
    db.deal.findMany({ where: { taskId: { in: ids } }, select: { taskId: true, listingId: true, status: true, createdAt: true, signedAt: true, updatedAt: true, visit: { select: { occurredAt: true, scheduledFor: true } } } }),
    typicalRent(db).catch(() => null),
  ]);
  return buildLadder({
    now: now.getTime(),
    tasks,
    calls: calls.map((c) => ({ taskId: c.taskId, source: typeof (c.payload as { source?: unknown } | null)?.source === "string" ? ((c.payload as { source: string }).source) : null, at: c.createdAt })),
    requests,
    slots,
    visits,
    deals,
    freeUntil: freeUntilFrom(process.env.MKAN_FREE_UNTIL_VIEWINGS),
    typicalRentRwf: rent,
    commissionPct: KIGALI_LONG_TERMS.commissionPct,
    sharePct: MKAN_TERMS.pct,
  });
}
