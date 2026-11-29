/**
 * Comparable homes for one query: one SQL query (haversine in Postgres) for the nearest monthly homes
 * within a beds window, then the same cleaning the dataset applies (unit type from the words, not a
 * sale or nightly ad, one row per re-posted home) and the nearest k. Pass the Prisma client in: the
 * Worker, the Mac scripts and the tests each own theirs.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { MAX_MONTHLY_RENT } from "@/lib/listing-gate-pure";
import { dedupKey, districtOf, MIN_MONTHLY_RENT, passesTextRules } from "./clean-pure";
import { inferUnitType, hasOwnGate, furnishedFromText, type UnitType } from "./unit-type-pure";
import { weightedMedian, comparableWeight, type Comparable, type PriceModel } from "./predict-pure";

export interface ComparableQuery {
  lat: number;
  lng: number;
  unitType: UnitType;
  bedrooms: number | null;
  /** The home itself, left out of its own comparables. */
  excludeId?: number;
  now?: Date;
  k?: number;
  /** Search radius in km (default 8). */
  radiusKm?: number;
}

interface Row {
  id: number;
  code: string | null;
  title: string | null;
  description: string | null;
  priceMonth: number;
  bedrooms: number | null;
  bathrooms: number | null;
  furnished: boolean | null;
  propertyType: string | null;
  source: string | null;
  hostId: string | null;
  at: Date;
  sector: string | null;
  neighbourhood: string | null;
  zoneKey: string | null;
  km: number;
}

export async function fetchComparables(
  db: Pick<PrismaClient, "$queryRaw">,
  q: ComparableQuery,
  model?: Pick<PriceModel, "typePool" | "knn">,
): Promise<{ comparables: Comparable[]; weightedMedian: number | null }> {
  const k = q.k ?? model?.knn.k ?? 10;
  const offset = model?.knn.offsetKm ?? 0.3;
  const tau = model?.knn.tauDays ?? 90;
  const now = q.now ?? new Date();
  const lo = q.bedrooms == null ? -1 : q.bedrooms - 1;
  const hi = q.bedrooms == null ? 99 : q.bedrooms + 1;
  const rows = await db.$queryRaw<Row[]>(Prisma.sql`
    SELECT * FROM (
      SELECT l.id, l.code, l.title, l.description, l."priceMonth", l.bedrooms, l.bathrooms, l.furnished,
             l."propertyType"::text AS "propertyType", l.source::text AS source, l."hostId",
             COALESCE(l."postedDate", l."createdAt") AS at, loc.sector, loc.neighbourhood, loc."zoneKey",
             2 * 6371 * asin(least(1, sqrt(
               power(sin(radians(loc.latitude - ${q.lat}) / 2), 2) +
               cos(radians(${q.lat})) * cos(radians(loc.latitude)) * power(sin(radians(loc.longitude - ${q.lng}) / 2), 2)
             ))) AS km
      FROM "Listing" l JOIN "Location" loc ON loc.id = l."locationId"
      WHERE l."rentPeriod" = 'MONTHLY' AND l."priceMonth" BETWEEN ${MIN_MONTHLY_RENT} AND ${MAX_MONTHLY_RENT}
        AND (l.bedrooms IS NULL OR l.bedrooms BETWEEN ${lo} AND ${hi})
        AND l.id <> ${q.excludeId ?? -1}
    ) c WHERE c.km <= ${q.radiusKm ?? 8} ORDER BY c.km ASC LIMIT 300`);

  const pool = (t: string) => model?.typePool[t] ?? t;
  const seen = new Set<string>();
  const out: Comparable[] = [];
  for (const r of rows) {
    if (!passesTextRules(r.title, r.description)) continue;
    const ut = inferUnitType({ title: r.title, description: r.description, propertyType: r.propertyType, bedrooms: r.bedrooms });
    if (pool(ut.type) !== pool(q.unitType)) continue;
    const district = districtOf(r);
    const key = dedupKey({ beds: r.bedrooms ?? 0, unitType: ut.type, district, sector: r.sector ?? "", neighbourhood: r.neighbourhood ?? "", price: r.priceMonth, hostId: r.hostId });
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: r.id,
      code: r.code,
      title: r.title,
      price: r.priceMonth,
      km: Number(r.km),
      ageDays: Math.max(0, (now.getTime() - new Date(r.at).getTime()) / 86_400_000),
      unitType: ut.type,
      bedrooms: r.bedrooms,
      bathrooms: r.bathrooms,
      furnished: r.furnished ?? furnishedFromText(r),
      ownGate: hasOwnGate(r),
      source: r.source,
    });
    if (out.length >= k) break;
  }
  const wm =
    out.length >= 3
      ? Math.exp(
          weightedMedian(
            out.map((c) => Math.log(c.price)),
            out.map((c) => comparableWeight(c.km, c.ageDays, { offsetKm: offset, tauDays: tau })),
          ),
        )
      : null;
  return { comparables: out, weightedMedian: wm };
}
