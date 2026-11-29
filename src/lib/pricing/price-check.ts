/**
 * priceCheck — the one call the chat tool, the /k price line and the scam signals use.
 *
 *   priceCheck(db, model, { listingId })                      a home on the site
 *   priceCheck(db, model, { features, price? })               "is 150k fair for a 1-bed in Kicukiro?"
 *
 * Returns { estimate, low, high, n, verdict, z, comparables, ... }; thresholds in predict-pure.ts.
 * `loadPriceModel` reads WaState `price-model:v1` (the trainer's JSON), cached for 10 minutes.
 */
import type { PrismaClient } from "@prisma/client";
import { districtOf } from "./clean-pure";
import { fetchComparables } from "./comparables";
import { judgePrice, predictPrice, type Comparable, type PriceEstimate, type PriceFeatures, type PriceModel, type Verdict } from "./predict-pure";
import { furnishedFromText, hasOwnGate, inferUnitType } from "./unit-type-pure";

export const PRICE_MODEL_KEY = "price-model:v1";

export interface PriceCheckInput {
  listingId?: number;
  /** Features of a home that is not on the site; needs lat/lng (or a district for the area model alone). */
  features?: PriceFeatures;
  /** The asking price to judge (a listing's own priceMonth when listingId is given). */
  price?: number;
}

export interface PriceCheck extends Omit<PriceEstimate, "logEstimate"> {
  price: number | null;
  verdict: Verdict | null;
  z: number | null;
  /** z <= -2.5: so far under the area that it is a question for the broker, not a deal. */
  tooGood: boolean;
  unitType: PriceFeatures["unitType"];
  comparables: Comparable[];
  modelVersion: number;
}

let cached: { at: number; model: PriceModel } | null = null;

export async function loadPriceModel(db: Pick<PrismaClient, "waState">, now = Date.now()): Promise<PriceModel | null> {
  if (cached && now - cached.at < 600_000) return cached.model;
  const row = await db.waState.findUnique({ where: { key: PRICE_MODEL_KEY } });
  if (!row) return null;
  cached = { at: now, model: row.value as unknown as PriceModel };
  return cached.model;
}

export async function priceCheck(db: Pick<PrismaClient, "$queryRaw">, model: PriceModel, input: PriceCheckInput): Promise<PriceCheck | null> {
  let features = input.features;
  let price = input.price ?? null;
  let excludeId: number | undefined;
  if (input.listingId != null) {
    const rows = await db.$queryRaw<
      Array<{
        id: number; title: string | null; description: string | null; priceMonth: number | null; bedrooms: number | null; bathrooms: number | null;
        furnished: boolean | null; propertyType: string | null; source: string | null; lat: number; lng: number;
        sector: string | null; neighbourhood: string | null; zoneKey: string | null;
      }>
    >`SELECT l.id, l.title, l.description, l."priceMonth", l.bedrooms, l.bathrooms, l.furnished, l."propertyType"::text AS "propertyType",
             l.source::text AS source, loc.latitude AS lat, loc.longitude AS lng, loc.sector, loc.neighbourhood, loc."zoneKey"
      FROM "Listing" l JOIN "Location" loc ON loc.id = l."locationId" WHERE l.id = ${input.listingId}`;
    const r = rows[0];
    if (!r) return null;
    excludeId = r.id;
    price = price ?? r.priceMonth;
    features = {
      unitType: inferUnitType(r).type,
      bedrooms: r.bedrooms,
      bathrooms: r.bathrooms,
      furnished: r.furnished ?? furnishedFromText(r),
      ownGate: hasOwnGate(r),
      source: r.source,
      district: districtOf(r),
      sector: r.sector,
      neighbourhood: r.neighbourhood,
      lat: r.lat,
      lng: r.lng,
    };
  }
  if (!features) return null;
  let comps: Comparable[] = [];
  if (features.lat != null && features.lng != null) {
    comps = (await fetchComparables(db, { lat: features.lat, lng: features.lng, unitType: features.unitType, bedrooms: features.bedrooms ?? null, excludeId }, model)).comparables;
  }
  const e = predictPrice(model, features, comps);
  const j = price != null && price > 0 ? judgePrice(model, price, e) : null;
  const { logEstimate: _log, ...rest } = e;
  return { ...rest, price: price ?? null, verdict: j?.verdict ?? null, z: j?.z ?? null, tooGood: j?.tooGood ?? false, unitType: features.unitType, comparables: comps, modelVersion: model.version };
}
