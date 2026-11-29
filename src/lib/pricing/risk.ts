/**
 * Scam and bait scan over the live monthly homes — loads the signals (read-only), scores each with risk-pure.
 * The scan script (scripts/pricing/risk-scan.ts) supplies the cover-photo hashes; nothing here writes.
 *
 * Wired in: the TikTok pick reads the scores through `loadRiskScores` (WaState `listing-risk:v1`, written by
 * `pnpm pricing:risk --apply`) and never picks a home at UNVERIFIED_AT or above (tiktok-post-pure ineligibleReason).
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { MAX_MONTHLY_RENT } from "@/lib/listing-gate-pure";
import type { PriceModel } from "./predict-pure";
import { priceCheck } from "./price-check";
import {
  baitByBroker, engagementBaseline, findDuplicates, placeholderPrices, scoreRisk,
  type AvailabilityEvent, type BaitStats, type EngagementBaseline, type RiskScore,
} from "./risk-pure";

export const RISK_KEY = "listing-risk:v1";

/** What `--apply` stores in WaState: ref -> score, so the TikTok pick and the chat can read it with one query. */
export interface StoredRisk { at: string; scores: Record<string, { s: number; top: string }> }

export interface RiskRow {
  id: number;
  ref: string;
  title: string;
  price: number;
  source: string | null;
  isPublished: boolean;
  district: string | null;
  broker: string | null;
  hash: string | null;
  priceZ: number | null;
  estimate: number | null;
  views: number | null;
  likes: number | null;
  risk: RiskScore;
}

/** The cover photo of every live monthly home, for the scan's dHash step. */
export async function liveHomes(db: Pick<PrismaClient, "$queryRaw">) {
  return db.$queryRaw<Array<{ id: number; code: string | null; title: string | null; description: string | null; priceMonth: number; cover: string | null; source: string | null; isPublished: boolean; district: string | null; address: string | null; hostSource: string | null; hostCreated: Date | null; brokerId: string | null; phones: string[] | null }>>`
    SELECT l.id, l.code, l.title, l.description, l."priceMonth", l."photoUrls"[1] AS cover, l.source::text AS source, l."isPublished",
           loc.state AS district, loc.address AS address, h."sourceHostId" AS "hostSource", h."createdAt" AS "hostCreated",
           (SELECT lb."brokerId" FROM "ListingBroker" lb WHERE lb."listingId" = l.id AND lb."brokerId" IS NOT NULL ORDER BY lb.id LIMIT 1) AS "brokerId",
           (SELECT array_agg(DISTINCT ph) FROM "ListingBroker" lb JOIN "Broker" b ON b.id = lb."brokerId", unnest(b.phones) ph WHERE lb."listingId" = l.id) AS phones
    FROM "Listing" l
    JOIN "Location" loc ON loc.id = l."locationId"
    LEFT JOIN "User" h ON h.id = l."hostId"
    WHERE l."rentPeriod" = 'MONTHLY' AND l."priceMonth" IS NOT NULL AND l."priceMonth" > 0 AND l."priceMonth" <= ${MAX_MONTHLY_RENT} AND l."lostAt" IS NULL`;
}

type Home = Awaited<ReturnType<typeof liveHomes>>[number];

export interface ScanResult { rows: RiskRow[]; placeholders: number[]; baseline: EngagementBaseline | null; bait: Array<{ broker: string } & BaitStats> }

/** TikTok handles seen per phone over ALL homes (not only live ones). Web hosts are per scraped page, so an agency's one line spans several of them honestly; only TikTok handles count. */
async function phoneHandles(db: Pick<PrismaClient, "$queryRaw">): Promise<Map<string, Set<string>>> {
  const rows = await db.$queryRaw<Array<{ ph: string; handle: string }>>`
    SELECT DISTINCT ph, h."sourceHostId" AS handle
    FROM "Listing" l
    JOIN "ListingBroker" lb ON lb."listingId" = l.id
    JOIN "Broker" b ON b.id = lb."brokerId"
    CROSS JOIN LATERAL unnest(b.phones) ph
    JOIN "User" h ON h.id = l."hostId" AND h."sourceHostId" LIKE 'tiktok:%'`;
  const out = new Map<string, Set<string>>();
  for (const r of rows) out.set(r.ph, (out.get(r.ph) ?? new Set()).add(r.handle));
  return out;
}

export async function availabilityEvents(db: Pick<PrismaClient, "$queryRaw">): Promise<AvailabilityEvent[]> {
  const ev = await db.$queryRaw<Array<{ listingId: number; a: string; at: Date; offered: boolean }>>`
    SELECT (payload->>'listingId')::int AS "listingId", payload->>'answer' AS a, "createdAt" AS at, (payload ? 'offered') AS offered
    FROM "AgentEvent" WHERE kind = 'broker_replied' AND payload->>'answer' IN ('confirmed', 'rented') AND payload->>'listingId' ~ '^[0-9]+$'`;
  const rq = await db.$queryRaw<Array<{ listingId: number; status: string; at: Date }>>`
    SELECT "listingId", status::text AS status, "respondedAt" AS at FROM "BrokerRequest" WHERE status IN ('AVAILABLE', 'RENTED') AND "respondedAt" IS NOT NULL`;
  return [
    ...ev.map((e) => ({ listingId: e.listingId, answer: (e.a === "confirmed" ? "yes" : "taken") as "yes" | "taken", at: e.at.getTime(), offeredOther: e.offered })),
    ...rq.map((e) => ({ listingId: e.listingId, answer: (e.status === "AVAILABLE" ? "yes" : "taken") as "yes" | "taken", at: e.at.getTime() })),
  ];
}

/**
 * Score every live monthly home. `hashes` maps a home id to its cover dHash (hex) when one is known.
 * Read-only: priceCheck issues SELECTs only.
 */
export async function scanRisk(
  db: Pick<PrismaClient, "$queryRaw" | "tikTokPost">,
  model: PriceModel | null,
  hashes: Map<number, string>,
  now = Date.now(),
  /** Precomputed price z / estimate per home (scripts/crm/.data/pricing/scored.csv): skips the 1.8 s comparables query per home. Homes not in it are checked live. */
  known: Map<number, { z: number; estimate: number }> = new Map(),
): Promise<ScanResult> {
  const homes: Home[] = await liveHomes(db);
  const placeholders = placeholderPrices(homes.map((h) => h.priceMonth));

  // engagement: each home's own TikTok post against its broker's posts (page-wide when the broker has fewer than 5)
  const posts = await db.tikTokPost.findMany({ where: { status: "POSTED", views: { not: null } }, select: { listingId: true, brokerHandle: true, views: true, likes: true, postedAt: true }, orderBy: { postedAt: "asc" } });
  const ownPost = new Map<number, { views: number | null; likes: number | null }>();
  for (const p of posts) ownPost.set(p.listingId, p);
  const global = engagementBaseline(posts);
  const byHandle = new Map<string, typeof posts>();
  for (const p of posts) if (p.brokerHandle) byHandle.set(p.brokerHandle, [...(byHandle.get(p.brokerHandle) ?? []), p]);

  const handleOf = (h: Home) => (h.hostSource?.startsWith("tiktok:") ? h.hostSource.slice(7) : h.hostSource ?? null);
  const brokerKey = (h: Home) => h.brokerId ?? (h.hostSource ? `host:${h.hostSource}` : null);

  const handles = await phoneHandles(db);
  const events = await availabilityEvents(db);
  const brokerOfListing = new Map<number, string>();
  for (const h of homes) { const k = brokerKey(h); if (k) brokerOfListing.set(h.id, k); }
  // events on homes that are no longer live still describe their broker
  const gone = await db.$queryRaw<Array<{ id: number; brokerId: string | null; hostSource: string | null }>>`
    SELECT l.id, (SELECT lb."brokerId" FROM "ListingBroker" lb WHERE lb."listingId" = l.id AND lb."brokerId" IS NOT NULL ORDER BY lb.id LIMIT 1) AS "brokerId", h."sourceHostId" AS "hostSource"
    FROM "Listing" l LEFT JOIN "User" h ON h.id = l."hostId" WHERE l."lostAt" IS NOT NULL`;
  for (const g of gone) { const k = g.brokerId ?? (g.hostSource ? `host:${g.hostSource}` : null); if (k) brokerOfListing.set(g.id, k); }
  const bait = baitByBroker(events, brokerOfListing);

  const dup = findDuplicates(homes.map((h) => ({ id: h.id, hash: hashes.get(h.id) ?? null, broker: brokerKey(h), price: h.priceMonth, area: h.address, phones: h.phones ?? [] })));

  // price checks are one comparables query each: run 10 at a time
  const pcs = new Map<number, Awaited<ReturnType<typeof priceCheck>>>();
  const live = homes.filter((x) => !known.has(x.id));
  if (model) {
    let next = 0;
    await Promise.all(Array.from({ length: 10 }, async () => {
      while (next < live.length) {
        const h = live[next++] as Home;
        pcs.set(h.id, await priceCheck(db, model, { listingId: h.id }).catch(() => null));
      }
    }));
  }
  const rows: RiskRow[] = [];
  for (const h of homes) {
    const k = known.get(h.id);
    const pc = k ? ({ z: k.z, estimate: k.estimate } as { z: number; estimate: number }) : pcs.get(h.id) ?? null;
    const handle = handleOf(h);
    const mine = handle ? byHandle.get(handle) : undefined;
    const baseline = mine && mine.length >= 5 ? engagementBaseline(mine) : global;
    const post = ownPost.get(h.id);
    const phoneN = Math.max(0, ...(h.phones ?? []).map((p) => handles.get(p)?.size ?? 0));
    const key = brokerKey(h);
    const risk = scoreRisk({
      title: h.title,
      description: h.description,
      price: h.priceMonth,
      priceZ: pc?.z ?? null,
      placeholder: placeholders.has(h.priceMonth),
      engagement: post ? { views: post.views, likes: post.likes, baseline } : null,
      dupOtherBrokers: dup.get(h.id)?.length ?? 0,
      phoneHandles: phoneN || undefined,
      handleAgeDays: h.hostCreated ? (now - h.hostCreated.getTime()) / 86_400_000 : null,
      bait: key ? bait.get(key) ?? null : null,
    });
    rows.push({
      id: h.id, ref: h.code?.trim() || `K${h.id}`, title: h.title ?? "", price: h.priceMonth, source: h.source, isPublished: h.isPublished,
      district: h.district, broker: key, hash: hashes.get(h.id) ?? null, priceZ: pc?.z ?? null, estimate: pc?.estimate ?? null,
      views: post?.views ?? null, likes: post?.likes ?? null, risk,
    });
  }
  return { rows, placeholders: [...placeholders].sort((a, b) => a - b), baseline: global, bait: [...bait].map(([broker, s]) => ({ broker, ...s })) };
}

/** The stored scores (WaState `listing-risk:v1`), or null when none were applied yet. Used by the TikTok pick. */
export async function loadRiskScores(db: Pick<PrismaClient, "waState">): Promise<StoredRisk | null> {
  const row = await db.waState.findUnique({ where: { key: RISK_KEY } });
  return (row?.value as unknown as StoredRisk | null) ?? null;
}

export const asJson = (v: StoredRisk) => v as unknown as Prisma.InputJsonValue;
