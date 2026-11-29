// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { guardDriverText, guardNumbers } from "@/components/agent/driver-pure";
import { pricingCard } from "@/lib/pricing/model-card-pure";
import { canSay, isGoodPrice, priceLine, rangeText, roundRange } from "@/lib/pricing/price-say-pure";

describe("ranges, never a point", () => {
  it("rounds outward to a step people text", () => {
    expect(roundRange(91_300, 183_900)).toEqual({ low: 90_000, high: 190_000 });
    expect(roundRange(42_000, 99_000)).toEqual({ low: 40_000, high: 100_000 });
    expect(rangeText(90_000, 190_000)).toBe("90k-190k");
  });
  it("cannot speak without a real range", () => {
    expect(canSay({ low: NaN, high: 10 })).toBe(false);
    expect(canSay({ low: 0, high: 10 })).toBe(false);
    expect(canSay({ low: 90_000, high: 80_000 })).toBe(false);
    expect(priceLine("en", { low: 0, high: 0, n: 5, verdict: "fair" })).toBeNull();
  });
});

describe("priceLine: verdict + range + n, in every language", () => {
  const c = { low: 91_000, high: 182_000, n: 10, verdict: "fair" as const, price: 150_000 };
  it("en", () => expect(priceLine("en", c)).toBe("150k is fair: similar homes nearby rent 90k-190k (10 homes)."));
  it("good deal / above", () => {
    expect(priceLine("en", { ...c, verdict: "good_deal", price: 100_000 })).toMatch(/^100k is a good price/);
    expect(priceLine("en", { ...c, verdict: "above", price: 250_000 })).toMatch(/^250k is on the high side/);
  });
  it("no price asked: just the range", () => {
    expect(priceLine("en", { ...c, price: null, verdict: null })).toBe("Similar homes nearby rent 90k-190k (10 homes).");
  });
  it("too good: ask the broker why, never a deal", () => {
    const l = priceLine("en", { ...c, verdict: "good_deal", tooGood: true, price: 30_000 })!;
    expect(l).toMatch(/far below/);
    expect(l).toMatch(/Ask the broker why/);
    expect(l).not.toMatch(/good price/);
  });
  it("a thin check (under 3 homes) speaks of the area, with no home count", () => {
    const l = priceLine("en", { ...c, n: 0 })!;
    expect(l).toMatch(/in the area usually rent 90k-190k/);
    expect(l).not.toMatch(/\(\d+ homes\)/);
  });
  it("rw, fr, sw, ar all carry the range, the count and the price", () => {
    for (const lang of ["rw", "fr", "sw", "ar"] as const) {
      const l = priceLine(lang, c)!;
      expect(l, lang).toContain("90k-190k");
      expect(l, lang).toContain("10");
      expect(l, lang).toContain("150k");
    }
    expect(priceLine("rw", c)).toMatch(/ni igiciro gikwiye/);
    expect(priceLine("ar", c)).toMatch(/سعر معقول/);
  });
  it("never says worth/value", () => {
    for (const v of ["good_deal", "fair", "above"] as const) expect(priceLine("en", { ...c, verdict: v })).not.toMatch(/worth|value/i);
  });
});

describe("'a good price for the area' only for a real good_deal", () => {
  it("only good_deal, and not the too-good tail", () => {
    expect(isGoodPrice({ verdict: "good_deal", tooGood: false })).toBe(true);
    expect(isGoodPrice({ verdict: "good_deal", tooGood: true })).toBe(false);
    expect(isGoodPrice({ verdict: "fair", tooGood: false })).toBe(false);
    expect(isGoodPrice({ verdict: "above", tooGood: false })).toBe(false);
    expect(isGoodPrice({ verdict: null })).toBe(false);
  });
});

describe("the number guard enforces it", () => {
  const tool = { similar_homes_rent: "90k-190k", low_rwf: 90_000, high_rwf: 190_000, homes_behind_it: 10, price_checked: "150k a month" };
  const ctx = (extra: Partial<Parameters<typeof guardDriverText>[1]> = {}) => ({
    allowed: guardNumbers("is 150k fair?", [tool]),
    tenantText: "is 150k fair?",
    anyConfirmed: false,
    budgetKnown: false,
    said: [],
    ...extra,
  });
  it("lets the range and the count through", () => {
    expect(guardDriverText("150k is fair: similar homes nearby rent 90k-190k (10 homes).", ctx()).ok).toBe(true);
  });
  it("refuses a made-up 'worth' number and a made-up count", () => {
    expect(guardDriverText("It is worth about 135k.", ctx()).ok).toBe(false);
    expect(guardDriverText("Similar homes rent 90k-190k (25 homes).", ctx()).ok).toBe(false);
  });
});

describe("the /monetize Pricing card", () => {
  const model = {
    winner: "hedonic",
    rows: 1198,
    createdAt: "2026-11-29T18:59:42+00:00",
    metrics: { models: { hedonic: { test: { mdape: 0.307, within20: 0.325, coverage80: 0.867 } } } },
    topAreas: [{ sector: "gasabo/kimironko", n: 160 }, { sector: "kicukiro/kanombe", n: 117 }],
    index: { months_of_history: 1.45 },
  };
  it("reads the holdout numbers of the winner", () => {
    expect(pricingCard(model)).toMatchObject({ winner: "hedonic", mdape: 0.307, within20: 0.325, coverage80: 0.867, rows: 1198, monthsOfHistory: 1.45 });
    expect(pricingCard(model)!.topAreas).toHaveLength(2);
  });
  it("is hidden when there is no model or no holdout", () => {
    expect(pricingCard(null)).toBeNull();
    expect(pricingCard({})).toBeNull();
    expect(pricingCard({ winner: "blend", metrics: { models: {} } })).toBeNull();
  });
});
