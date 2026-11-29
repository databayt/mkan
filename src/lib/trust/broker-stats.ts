/**
 * Broker reliability from our own records — read-only SQL, db passed in (the Worker, the scripts and the
 * tests each own theirs). The measures and thresholds are in broker-score-pure.ts; docs/engage.md has the maths.
 *
 *   asked / answered / yes     BrokerRequest, last STATS_DAYS days, sent asks only, not "joined" (a later tenant joining
 *                              an ask is not another ask)
 *   yes then taken             a "yes it is free" with no viewing held from that request (visitId null) after which, within 7 days,
 *                              the home was marked lost or the same broker answered "rented" on it
 *   reply minutes              Broker.replyMinutes
 *   ratings                    AgentEvent feedback {kind:"score", who:"tenant"} on a deal, credited to the deal's broker
 */
import type { PrismaClient } from "@prisma/client";
import { scoreBroker, type BrokerScore, type BrokerStats, type Tier } from "./broker-score-pure";
import type { WeekFacts } from "./broker-message-pure";

export const STATS_DAYS = 90;

export interface BrokerRow {
  brokerId: string;
  userId: string;
  name: string;
  language: string | null;
  stats: BrokerStats;
  week: WeekFacts;
  result: BrokerScore;
}

type Db = Pick<PrismaClient, "$queryRaw">;

export async function loadBrokerRows(db: Db, now: Date = new Date()): Promise<BrokerRow[]> {
  const since = new Date(now.getTime() - STATS_DAYS * 86_400_000);
  const week = new Date(now.getTime() - 7 * 86_400_000);
  const rows = await db.$queryRaw<
    Array<{
      brokerId: string; userId: string; name: string; language: string | null; replyMinutes: number | null;
      asked: number; answered: number; yes: number; yesThenTaken: number; weekAsked: number; weekAnswered: number; weekViewings: number;
    }>
  >`
    SELECT b.id AS "brokerId", b."userId" AS "userId", b.name, b."preferredLanguage" AS language, b."replyMinutes",
           COUNT(*)::int AS asked,
           COUNT(*) FILTER (WHERE r.status IN ('AVAILABLE','RENTED') AND r."respondedAt" IS NOT NULL)::int AS answered,
           COUNT(*) FILTER (WHERE r.status = 'AVAILABLE' AND r."respondedAt" IS NOT NULL)::int AS yes,
           COUNT(*) FILTER (WHERE r.status = 'AVAILABLE' AND r."respondedAt" IS NOT NULL AND r."visitId" IS NULL AND (
                              (l."lostAt" IS NOT NULL AND l."lostAt" > r."respondedAt" AND l."lostAt" < r."respondedAt" + interval '7 days')
                              OR EXISTS (SELECT 1 FROM "BrokerRequest" r2 WHERE r2."listingId" = r."listingId" AND r2."brokerUserId" = r."brokerUserId"
                                           AND r2.status = 'RENTED' AND r2."respondedAt" > r."respondedAt" AND r2."respondedAt" < r."respondedAt" + interval '7 days')
                            ))::int AS "yesThenTaken",
           COUNT(*) FILTER (WHERE r."createdAt" >= ${week})::int AS "weekAsked",
           COUNT(*) FILTER (WHERE r."createdAt" >= ${week} AND r.status IN ('AVAILABLE','RENTED') AND r."respondedAt" IS NOT NULL)::int AS "weekAnswered",
           COUNT(*) FILTER (WHERE r."createdAt" >= ${week} AND r."visitId" IS NOT NULL)::int AS "weekViewings"
    FROM "BrokerRequest" r
    JOIN "Listing" l ON l.id = r."listingId"
    JOIN "Broker" b ON b."userId" = r."brokerUserId"
    WHERE r."createdAt" >= ${since} AND r.channel <> 'joined' AND r."sentAt" IS NOT NULL AND b."mergedIntoId" IS NULL
    GROUP BY b.id`;
  const ratings = await db
    .$queryRaw<Array<{ brokerId: string; n: number; avg: number }>>`
      SELECT d."brokerId" AS "brokerId", COUNT(*)::int AS n, AVG((e.payload->>'score')::float) AS avg
      FROM "AgentEvent" e JOIN "Deal" d ON d.id = e.payload->>'dealId'
      WHERE e.kind = 'feedback' AND e.payload->>'kind' = 'score' AND e.payload->>'who' = 'tenant' AND d."brokerId" IS NOT NULL
      GROUP BY d."brokerId"`
    .catch(() => []);
  const byBroker = new Map(ratings.map((r) => [r.brokerId, r]));
  return rows.map((r) => {
    const rt = byBroker.get(r.brokerId);
    const stats: BrokerStats = { asked: r.asked, answered: r.answered, yes: r.yes, yesThenTaken: r.yesThenTaken, replyMinutes: r.replyMinutes, ratingN: rt?.n ?? 0, ratingAvg: rt?.avg ?? null };
    return { brokerId: r.brokerId, userId: r.userId, name: r.name, language: r.language, stats, week: { asked: r.weekAsked, answered: r.weekAnswered, viewings: r.weekViewings }, result: scoreBroker(stats) };
  });
}

export interface TierBook {
  /** Tier by broker user id (what ListingBroker.userId and BrokerRequest.brokerUserId carry). */
  byUser: Map<string, Tier>;
  at: number;
}

let cache: TierBook | null = null;
const TTL_MS = 30 * 60_000;

/** The tiers the ranker reads: cached for 30 minutes, empty (no boost) when the read fails. */
export async function loadTierBook(db: Db, now = Date.now()): Promise<TierBook> {
  if (cache && now - cache.at < TTL_MS) return cache;
  try {
    const rows = await loadBrokerRows(db, new Date(now));
    cache = { at: now, byUser: new Map(rows.flatMap((r) => (r.result.tier ? [[r.userId, r.result.tier] as const] : []))) };
  } catch {
    cache = { at: now - TTL_MS + 60_000, byUser: new Map() };
  }
  return cache;
}

const ORDER: Record<Tier, number> = { bronze: 1, silver: 2, gold: 3 };

/** The best tier among a home's brokers (it is often posted by several). */
export function bestTier(userIds: readonly string[], book: Pick<TierBook, "byUser">): Tier | null {
  let best: Tier | null = null;
  for (const u of userIds) {
    const t = book.byUser.get(u);
    if (t && (best == null || ORDER[t] > ORDER[best])) best = t;
  }
  return best;
}
