/**
 * The price model at run time — pure, Worker-safe, no imports beyond types. It reads the JSON that
 * `scripts/pricing/train.py` writes (WaState `price-model:v1`) and turns a home's features, plus
 * optional comparables, into an estimate and an 80% fair range. Maths: docs/pricing.md.
 *
 *   ln(rent) = intercept + type + b_beds*beds + b_baths*baths + furnished + gate + source + area effects
 *   comparable i: weight w_i = 1/(d_i + 0.3 km)^2 * exp(-age_i / 90 d); each comparable's ln(rent) is
 *                 moved to this home's beds / baths / furnishing / gate / source before the weighted median
 *   estimate = exp( winner of { hedonic, 50/50 blend with the comparables' median } )
 *   fair range = exp( ln(estimate) -/+ q80 ), q80 from split-conformal calibration (log scale)
 *
 * Verdict thresholds (documented here, the one place): z = (ln(price) - ln(estimate)) / sigmaHat with
 * sigmaHat = q80 / 1.2816, so |z| < 1.2816 is exactly "inside the 80% range".
 *   z <= -1.2816  good_deal   (below the range)
 *   z >= +1.2816  above       (above the range)
 *   otherwise     fair
 *   z <= -2.5     tooGood: a price this far under the area is a reason to ask, not a deal; the scam lane
 *                 reads it. Price alone never calls a scam.
 */
import type { UnitType } from "./unit-type-pure";

export interface PriceModel {
  version: number;
  winner: "hedonic" | "blend" | "knn_adj";
  typePool: Record<string, string>;
  knn: { adjusted: boolean; k: number; offsetKm: number; tauDays: number; minComps: number; bedsWindow: number };
  blend: { wHedonic: number; wKnn: number };
  hedonic: {
    intercept: number;
    coef: Record<string, number>;
    area: { district: Record<string, number>; sector: Record<string, number>; neighbourhood: Record<string, number> };
    caps: { beds: number; baths: number };
  };
  conformal: { level: number; q80: number; sigmaHat: number; z80: number };
  verdict: { goodDealZ: number; aboveZ: number; tooGoodZ: number };
}

export interface PriceFeatures {
  unitType: UnitType;
  bedrooms?: number | null;
  bathrooms?: number | null;
  /** null = not stated (its own level, not a guess). */
  furnished?: boolean | null;
  ownGate?: boolean;
  source?: "TIKTOK" | "WEB" | string | null;
  district?: string | null;
  sector?: string | null;
  neighbourhood?: string | null;
  lat?: number | null;
  lng?: number | null;
}

export interface Comparable {
  id: number;
  code?: string | null;
  title?: string | null;
  price: number;
  km: number;
  ageDays: number;
  unitType: UnitType;
  bedrooms: number | null;
  bathrooms?: number | null;
  furnished?: boolean | null;
  ownGate?: boolean;
  source?: string | null;
}

export type Verdict = "good_deal" | "fair" | "above";

export interface PriceEstimate {
  estimate: number;
  low: number;
  high: number;
  logEstimate: number;
  /** Comparables that fed the estimate (0 when the area model alone answered). */
  n: number;
  method: "blend" | "hedonic" | "knn_adj";
  hedonic: number;
  /** Adjusted weighted median of the comparables, null with fewer than `minComps`. */
  comparablesMedian: number | null;
  /** Finest area the model knows this home's place at. */
  areaLevel: "neighbourhood" | "sector" | "district" | "city";
}

const poolType = (m: PriceModel, t: string) => m.typePool[t] ?? t;

/** Shrunk mean of one cell: (n*ybar + k*mu_parent) / (n + k). Empirical Bayes, k = sigma2_within / tau2_between. */
export function shrink(n: number, ybar: number, muParent: number, k: number): number {
  return (n * ybar + k * muParent) / (n + k);
}

export function weightedMedian(values: number[], weights: number[]): number {
  const idx = values.map((_, i) => i).sort((a, b) => values[a]! - values[b]!);
  const total = weights.reduce((s, w) => s + w, 0);
  let acc = 0;
  for (const i of idx) {
    acc += weights[i]!;
    if (acc >= total / 2) return values[i]!;
  }
  return values[idx[idx.length - 1]!]!;
}

/** The comparable's weight: closer and newer count more. */
export function comparableWeight(km: number, ageDays: number, knn: Pick<PriceModel["knn"], "offsetKm" | "tauDays">): number {
  return (1 / (km + knn.offsetKm) ** 2) * Math.exp(-Math.max(0, ageDays) / knn.tauDays);
}

/** The part of the fitted line a comparable can be adjusted for: beds, baths, furnishing, gate, source. */
export function adjustableTerm(m: PriceModel, f: Pick<PriceFeatures, "bedrooms" | "bathrooms" | "furnished" | "ownGate" | "source">): number {
  const c = m.hedonic.coef;
  const { beds, baths } = m.hedonic.caps;
  return (
    (c.beds ?? 0) * Math.min(f.bedrooms ?? 1, beds) +
    (c.baths ?? 0) * Math.min(f.bathrooms ?? 1, baths) +
    (f.furnished === true ? (c.furnished_yes ?? 0) : 0) +
    (f.furnished === false ? (c.furnished_no ?? 0) : 0) +
    (f.ownGate ? (c.own_gate ?? 0) : 0) +
    (f.source === "WEB" ? (c.source_web ?? 0) : 0)
  );
}

export function areaTerm(m: PriceModel, f: Pick<PriceFeatures, "district" | "sector" | "neighbourhood">): { term: number; level: PriceEstimate["areaLevel"] } {
  const a = m.hedonic.area;
  let level: PriceEstimate["areaLevel"] = "city";
  let term = 0;
  if (f.district && f.district in a.district) {
    term += a.district[f.district]!;
    level = "district";
  }
  if (f.sector && f.sector in a.sector) {
    term += a.sector[f.sector]!;
    level = "sector";
  }
  if (f.neighbourhood && f.neighbourhood in a.neighbourhood) {
    term += a.neighbourhood[f.neighbourhood]!;
    level = "neighbourhood";
  }
  return { term, level };
}

/** ln(rent) from the area model alone (the hedonic ridge). Predicts at the model's reference date: the trend term is not extrapolated. */
export function predictHedonicLog(m: PriceModel, f: PriceFeatures): { log: number; level: PriceEstimate["areaLevel"] } {
  const t = poolType(m, f.unitType);
  const c = m.hedonic.coef;
  const typeTerm = t === "apartment" ? 0 : (c[`type_${t}`] ?? 0);
  const { term, level } = areaTerm(m, f);
  return { log: m.hedonic.intercept + typeTerm + adjustableTerm(m, f) + term, level };
}

/** Weighted median of the comparables' ln(rent), each moved to `f`'s beds / baths / furnishing / gate / source. */
export function comparablesLog(m: PriceModel, f: PriceFeatures, comps: Comparable[]): number | null {
  const usable = comps.filter((c) => c.price > 0 && poolType(m, c.unitType) === poolType(m, f.unitType));
  if (usable.length < m.knn.minComps) return null;
  const q = adjustableTerm(m, f);
  const ys = usable.map((c) => Math.log(c.price) + (m.knn.adjusted ? q - adjustableTerm(m, c) : 0));
  const ws = usable.map((c) => comparableWeight(c.km, c.ageDays, m.knn));
  return weightedMedian(ys, ws);
}

export function predictPrice(m: PriceModel, f: PriceFeatures, comps: Comparable[] = []): PriceEstimate {
  const h = predictHedonicLog(m, f);
  const k = comparablesLog(m, f, comps);
  let log = h.log;
  let method: PriceEstimate["method"] = "hedonic";
  if (k != null && m.winner === "blend") {
    log = m.blend.wHedonic * h.log + m.blend.wKnn * k;
    method = "blend";
  } else if (k != null && m.winner === "knn_adj") {
    log = k;
    method = "knn_adj";
  }
  const q = m.conformal.q80;
  return {
    estimate: Math.exp(log),
    low: Math.exp(log - q),
    high: Math.exp(log + q),
    logEstimate: log,
    n: k != null ? comps.length : 0,
    method,
    hedonic: Math.exp(h.log),
    comparablesMedian: k != null ? Math.exp(k) : null,
    areaLevel: h.level,
  };
}

/** z-score and verdict for an asking price against an estimate (thresholds in the file header). */
export function judgePrice(m: PriceModel, price: number, e: Pick<PriceEstimate, "logEstimate">): { z: number; verdict: Verdict; tooGood: boolean } {
  const z = (Math.log(price) - e.logEstimate) / m.conformal.sigmaHat;
  const verdict: Verdict = z <= m.verdict.goodDealZ ? "good_deal" : z >= m.verdict.aboveZ ? "above" : "fair";
  return { z, verdict, tooGood: z <= m.verdict.tooGoodZ };
}

/** Split-conformal quantile: the ceil((n+1)*level)-th smallest |residual|. About `level` of new homes fall within +/- this. */
export function conformalQuantile(residuals: number[], level = 0.8): number {
  const r = residuals.map(Math.abs).sort((a, b) => a - b);
  const k = Math.min(r.length, Math.ceil((r.length + 1) * level));
  return r[k - 1]!;
}
