import { describe, expect, it } from "vitest";
import {
  adjustableTerm, comparableWeight, comparablesLog, conformalQuantile, judgePrice, predictHedonicLog, predictPrice,
  shrink, weightedMedian, type Comparable, type PriceModel,
} from "@/lib/pricing/predict-pure";

const model: PriceModel = {
  version: 1,
  winner: "blend",
  typePool: { room_salon: "room" },
  knn: { adjusted: true, k: 10, offsetKm: 0.3, tauDays: 90, minComps: 3, bedsWindow: 1 },
  blend: { wHedonic: 0.5, wKnn: 0.5 },
  hedonic: {
    intercept: 12,
    coef: { type_room: -0.5, type_house: -0.2, beds: 0.25, baths: 0.2, furnished_yes: 0.5, furnished_no: 0.1, own_gate: 0, source_web: 0.4 },
    area: { district: { kicukiro: 0.1 }, sector: { "kicukiro/gikondo": -0.3 }, neighbourhood: {} },
    caps: { beds: 6, baths: 4 },
  },
  conformal: { level: 0.8, q80: 0.64, sigmaHat: 0.64 / 1.2815515655446004, z80: 1.2815515655446004 },
  verdict: { goodDealZ: -1.2815515655446004, aboveZ: 1.2815515655446004, tooGoodZ: -2.5 },
};

// seeded RNG so the coverage test never flakes
function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const normal = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

describe("shrinkage (empirical Bayes)", () => {
  it("hand-computed: n=4, ybar=12, parent=11, k=4 -> (4*12 + 4*11)/8 = 11.5", () => {
    expect(shrink(4, 12, 11, 4)).toBeCloseTo(11.5, 10);
  });
  it("3 homes lean on the parent, 180 stand alone", () => {
    expect(shrink(3, 13, 12, 6)).toBeCloseTo((39 + 72) / 9, 10);
    expect(shrink(180, 13, 12, 6)).toBeCloseTo(12.9677, 3);
  });
  it("k=0 is the raw mean, huge k is the parent", () => {
    expect(shrink(5, 13, 12, 0)).toBe(13);
    expect(shrink(5, 13, 12, 1e9)).toBeCloseTo(12, 6);
  });
});

describe("comparables maths", () => {
  it("weighted median", () => {
    expect(weightedMedian([1, 2, 3], [1, 1, 1])).toBe(2);
    expect(weightedMedian([1, 2, 3], [5, 1, 1])).toBe(1);
    expect(weightedMedian([10, 20], [1, 3])).toBe(20);
  });
  it("w = 1/(d+0.3)^2 * exp(-age/90)", () => {
    expect(comparableWeight(0.2, 0, model.knn)).toBeCloseTo(4, 10);
    expect(comparableWeight(0.2, 90, model.knn)).toBeCloseTo(4 / Math.E, 10);
    expect(comparableWeight(1.7, 0, model.knn)).toBeCloseTo(0.25, 10);
  });
});

describe("hedonic prediction", () => {
  it("hand-computed: 1-bed furnished apartment in Gikondo", () => {
    // 12 + 0 (apartment) + 0.25*1 + 0.2*1 + 0.5 + area (0.1 - 0.3) = 12.75
    const p = predictHedonicLog(model, { unitType: "apartment", bedrooms: 1, bathrooms: 1, furnished: true, district: "kicukiro", sector: "kicukiro/gikondo" });
    expect(p.log).toBeCloseTo(12.75, 10);
    expect(p.level).toBe("sector");
  });
  it("room_salon is pooled with room; unknown area adds nothing", () => {
    const a = predictHedonicLog(model, { unitType: "room_salon", bedrooms: 1, bathrooms: 1 });
    const b = predictHedonicLog(model, { unitType: "room", bedrooms: 1, bathrooms: 1 });
    expect(a.log).toBe(b.log);
    expect(a.level).toBe("city");
  });
});

const comp = (price: number, km: number, over: Partial<Comparable> = {}): Comparable => ({
  id: Math.round(price), price, km, ageDays: 0, unitType: "apartment", bedrooms: 1, bathrooms: 1, furnished: null, ...over,
});

describe("predictPrice", () => {
  const f = { unitType: "apartment" as const, bedrooms: 1, bathrooms: 1, furnished: null, district: "kicukiro", sector: "kicukiro/gikondo" };
  it("falls back to the area model with fewer than 3 comparables", () => {
    const e = predictPrice(model, f, [comp(300_000, 0.5), comp(310_000, 0.6)]);
    expect(e.method).toBe("hedonic");
    expect(e.n).toBe(0);
    expect(e.estimate).toBeCloseTo(Math.exp(12.25), 3);
  });
  it("blends 50/50 in log space and brackets the estimate by exp(+-q80)", () => {
    const comps = [comp(300_000, 0.4), comp(320_000, 0.8), comp(340_000, 1.0), comp(360_000, 2.0)];
    const e = predictPrice(model, f, comps);
    expect(e.method).toBe("blend");
    expect(e.n).toBe(4);
    const k = Math.log(e.comparablesMedian!);
    expect(e.logEstimate).toBeCloseTo(0.5 * Math.log(e.hedonic) + 0.5 * k, 10);
    expect(e.low).toBeCloseTo(e.estimate * Math.exp(-0.64), 6);
    expect(e.high).toBeCloseTo(e.estimate * Math.exp(0.64), 6);
  });
  it("adjusts a 2-bed furnished comparable down to this 1-bed with no furnishing stated", () => {
    const c = comp(500_000, 0.1, { bedrooms: 2, furnished: true });
    const adj = Math.log(500_000) + adjustableTerm(model, f) - adjustableTerm(model, c);
    const log = comparablesLog(model, f, [c, c, c])!;
    expect(log).toBeCloseTo(adj, 10);
    expect(Math.exp(log)).toBeLessThan(500_000);
  });
  it("ignores comparables of another unit type", () => {
    expect(comparablesLog(model, f, [comp(1, 1, { unitType: "house" }), comp(1, 1, { unitType: "house" }), comp(1, 1, { unitType: "house" })])).toBeNull();
  });
});

describe("verdicts", () => {
  const e = { logEstimate: Math.log(300_000) };
  const s = model.conformal.sigmaHat;
  it("inside the 80% range is fair", () => {
    expect(judgePrice(model, 300_000, e).verdict).toBe("fair");
    expect(judgePrice(model, Math.exp(Math.log(300_000) + 1.2 * s), e).verdict).toBe("fair");
  });
  it("outside it is good_deal or above", () => {
    expect(judgePrice(model, Math.exp(Math.log(300_000) + 1.3 * s), e).verdict).toBe("above");
    expect(judgePrice(model, Math.exp(Math.log(300_000) - 1.3 * s), e).verdict).toBe("good_deal");
  });
  it("z = ln(price/estimate)/sigmaHat; <= -2.5 is tooGood", () => {
    const j = judgePrice(model, Math.exp(Math.log(300_000) - 2.6 * s), e);
    expect(j.z).toBeCloseTo(-2.6, 10);
    expect(j.tooGood).toBe(true);
    expect(judgePrice(model, 300_000 * 0.5, e).tooGood).toBe(false);
  });
  it("the 80% range edges are z = +-1.2816", () => {
    const e2 = predictPrice(model, { unitType: "apartment", bedrooms: 1 });
    expect(judgePrice(model, e2.high, e2).z).toBeCloseTo(1.2815515655446004, 6);
    expect(judgePrice(model, e2.low, e2).z).toBeCloseTo(-1.2815515655446004, 6);
  });
});

describe("split conformal", () => {
  it("picks the ceil((n+1)*0.8)-th smallest |residual|", () => {
    expect(conformalQuantile([-1, 2, -3, 4, 5, 6, 7, 8, 9])).toBe(8);
  });
  it("covers ~80% of new points on synthetic data", () => {
    const r = rng(42);
    const cal = Array.from({ length: 600 }, () => 0.5 * normal(r));
    const q = conformalQuantile(cal, 0.8);
    const test = Array.from({ length: 20_000 }, () => 0.5 * normal(r));
    const cover = test.filter((x) => Math.abs(x) <= q).length / test.length;
    expect(cover).toBeGreaterThan(0.77);
    expect(cover).toBeLessThan(0.83);
    expect(q).toBeCloseTo(0.5 * 1.2816, 1);
  });
});
