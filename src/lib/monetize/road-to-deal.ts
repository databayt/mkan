import "server-only";
/**
 * Loads the road to the first paid deal (road-to-deal-pure.ts). Read-only: counts and one first line per
 * chat, which never leaves this file (only the arrival kind does).
 */
import { db } from "@/lib/db";
import { MKAN_TERMS } from "@/components/agent/intro-pure";
import { KIGALI_LONG_TERMS } from "@/components/agent/cost";
import { T } from "@/components/agent/loop-numbers-pure";

import { fixedCostsRwf } from "./costs";
import { REAL_PERSON } from "./team";
import { loadLadder } from "./ladder";
import { buildRoadToDeal, type ArrivalRow, type RoadToDeal } from "./road-to-deal-pure";

const DAY = 86_400_000;

export async function loadRoadToDeal(now = Date.now()): Promise<RoadToDeal | null> {
  const since = new Date(now - 30 * DAY);
  try {
    const [posts, asks, visits, deals, openDeals, paidTotal, arrivals, calls, rent, funnel, connects] = await Promise.all([
      db.tikTokPost.findMany({
        where: { OR: [{ postedAt: { gte: since } }, { status: "FAILED", updatedAt: { gte: since } }] },
        select: { status: true, reason: true, postedAt: true, updatedAt: true },
      }),
      // Asks that really went out (agent-funnel.ts): a skipped or queued one is not "asked".
      db.brokerRequest.findMany({ where: { sentAt: { gte: since }, channel: { not: "joined" } }, select: { status: true, sentAt: true, respondedAt: true } }),
      db.listingVisit.findMany({ where: { createdAt: { gte: since } }, select: { createdAt: true } }),
      db.deal.findMany({ where: { OR: [{ createdAt: { gte: since } }, { paidAt: { gte: since } }] }, select: { status: true, createdAt: true, paidAt: true } }),
      db.deal.count({ where: { status: { in: ["VIEWED", "SIGNED"] } } }),
      db.deal.count({ where: { status: "PAID" } }),
      // Real people's chats only (team.ts); the first thing they wrote, cut short.
      db.$queryRaw<{ createdAt: Date; firstText: string | null; refSource: string | null; refListingId: number | null }[]>`
        SELECT t."createdAt", t."refSource", t."refListingId",
               (SELECT left(x.m->>'text', 400) FROM jsonb_array_elements(t.messages) WITH ORDINALITY x(m, i)
                 WHERE x.m->>'role' = 'user' ORDER BY x.i LIMIT 1) AS "firstText"
        FROM "AgentTask" t LEFT JOIN "AgentProfile" p ON p.id = t."profileId"
        WHERE t."createdAt" >= ${since} AND ${REAL_PERSON}
        ORDER BY t."createdAt" DESC LIMIT 3000`,
      // Chats the "call" nudge started: 0 until that ships.
      db.agentEvent.findMany({ where: { kind: "call_nudge", createdAt: { gte: since } }, distinct: ["taskId"], select: { taskId: true } }),
      // The median rent of the homes that are live on the broker path (load.ts keeps the same band).
      db.$queryRaw<{ live: number | null }[]>`
        SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY l."priceMonth")::float AS live
        FROM "Listing" l
        WHERE l."priceMonth" BETWEEN 60000 AND 15000000
          AND l."isPublished" = false AND l."lostAt" IS NULL AND l.source::text IN ('TIKTOK', 'WEB')`,
      // The one-unit ladder; a failed read hides it, not the section.
      loadLadder(db, new Date(now)).catch(() => null),
      // Numbers exchanged (connect.ts): one row per tenant and home.
      db.waState.findMany({ where: { key: { startsWith: "connected:" }, updatedAt: { gte: since } }, select: { value: true }, take: 5000 }),
    ]);
    const road = buildRoadToDeal({
      now,
      posts,
      asks,
      viewingDates: visits.map((v) => v.createdAt),
      deals,
      connects: connects.map((c) => {
        const v = c.value as { at?: string; tenantThumb?: string; brokerThumb?: string } | null;
        const at = v?.at ? new Date(v.at) : null;
        return { at: at && !Number.isNaN(at.getTime()) ? at : null, talked: v?.tenantThumb === "up" || v?.brokerThumb === "up" };
      }),
      openDeals,
      arrivals: arrivals as ArrivalRow[],
      callChats: calls.length,
      paidTotal,
      fixedMonthlyRwf: Object.values(fixedCostsRwf()).reduce((a, b) => a + b, 0),
      medianRentRwf: rent[0]?.live ?? null,
      leanRentRwf: T.leanRent,
      commissionPct: KIGALI_LONG_TERMS.commissionPct,
      sharePct: MKAN_TERMS.pct,
      paidGoal: T.paidGoal,
    });
    return { ...road, funnel };
  } catch {
    // A failed read hides the section, never the page (load.ts's rule).
    return null;
  }
}
