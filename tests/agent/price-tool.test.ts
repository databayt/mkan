// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));
const load = vi.fn();
const check = vi.fn();
vi.mock("@/lib/pricing/price-check", () => ({ loadPriceModel: (...a: unknown[]) => load(...a), priceCheck: (...a: unknown[]) => check(...a) }));

const { areaFeatures, noteFacts, priceNotesFor, priceToolResult } = await import("@/components/agent/price-tool");

const model = { hedonic: { area: { district: { gasabo: 0.1 }, sector: { "gasabo/kimironko": 0.2 }, neighbourhood: { "gasabo/kimironko/kibagabaga": 0.3 } } } };
const result = (over = {}) => ({ estimate: 135_000, low: 91_000, high: 182_000, n: 10, method: "hedonic", hedonic: 1, comparablesMedian: null, areaLevel: "sector", price: 150_000, verdict: "fair", z: 0.2, tooGood: false, unitType: "apartment", comparables: [], modelVersion: 1, ...over });
const home = { id: 7, title: "2-bedroom in Kimironko", cost: { period: "month", headline: 150_000 } };

beforeEach(() => {
  load.mockReset();
  check.mockReset();
});

describe("price_check tool", () => {
  it("hides itself when there is no saved model", async () => {
    load.mockResolvedValue(null);
    const r = await priceToolResult({ home, price: null, lang: "en" });
    expect(r).toHaveProperty("unavailable");
    expect(check).not.toHaveBeenCalled();
    expect((await priceNotesFor([{ id: 7, cost: { period: "month" } }])).size).toBe(0);
  });

  it("answers with a rounded range, n and the line; never the estimate", async () => {
    load.mockResolvedValue(model);
    check.mockResolvedValue(result());
    const r = (await priceToolResult({ home, price: null, lang: "en" })) as Record<string, unknown>;
    expect(r.similar_homes_rent).toBe("90k-190k");
    expect(r.homes_behind_it).toBe(10);
    expect(r.verdict).toBe("fair");
    expect(r.line_in_tenant_language).toBe("150k is fair: similar homes nearby rent 90k-190k (10 homes).");
    expect(JSON.stringify(r)).not.toMatch(/135000|135k|estimate/);
  });

  it("speaks the tenant's language", async () => {
    load.mockResolvedValue(model);
    check.mockResolvedValue(result());
    const r = (await priceToolResult({ home, price: null, lang: "rw" })) as Record<string, string>;
    expect(r.line_in_tenant_language).toMatch(/ni igiciro gikwiye/);
  });

  it("a nightly home is not checked", async () => {
    load.mockResolvedValue(model);
    const r = await priceToolResult({ home: { ...home, cost: { period: "night", headline: 80_000 } }, price: null, lang: "en" });
    expect(r).toHaveProperty("unavailable");
  });

  it("flags far-below prices so the chat never calls them a deal", async () => {
    load.mockResolvedValue(model);
    check.mockResolvedValue(result({ price: 30_000, verdict: "good_deal", tooGood: true }));
    const r = (await priceToolResult({ home, price: 30_000, lang: "en" })) as Record<string, string>;
    expect(r.far_below_area).toBe(true);
    expect(r.line_in_tenant_language).toMatch(/Ask the broker why/);
  });

  it("a price with no home needs a place the model knows", async () => {
    load.mockResolvedValue(model);
    check.mockResolvedValue(result({ n: 0 }));
    const r = (await priceToolResult({ home: null, price: 150_000, area: "Kimironko", bedrooms: 1, lang: "en" })) as Record<string, string>;
    expect(r.line_in_tenant_language).toMatch(/in the area usually rent/);
    expect(check.mock.calls[0]![2]).toMatchObject({ features: { district: "gasabo", sector: "gasabo/kimironko", unitType: "apartment", bedrooms: 1 }, price: 150_000 });
    expect(await priceToolResult({ home: null, price: 150_000, area: "Atlantis", lang: "en" })).toHaveProperty("unavailable");
    expect(await priceToolResult({ home: null, price: 150_000, lang: "en" })).toHaveProperty("unavailable");
  });

  it("finds the finest level of a named place", () => {
    expect(areaFeatures(model as never, "Kibagabaga")).toEqual({ district: "gasabo", neighbourhood: "gasabo/kimironko/kibagabaga" });
    expect(areaFeatures(model as never, "gasabo")).toEqual({ district: "gasabo" });
  });
});

describe("candidate price facts", () => {
  it("'good price for the area' is carried only for a real good_deal", async () => {
    load.mockResolvedValue(model);
    check.mockResolvedValueOnce(result({ verdict: "good_deal", price: 100_000 })).mockResolvedValueOnce(result({ verdict: "fair" })).mockResolvedValueOnce(result({ verdict: "good_deal", tooGood: true }));
    const notes = await priceNotesFor([1, 2, 3].map((id) => ({ id, cost: { period: "month" } })));
    expect(noteFacts(notes.get(1)!)).toMatchObject({ similar_homes_rent: "90k-190k", homes_behind_it: 10, good_price_for_area: true });
    expect(noteFacts(notes.get(2)!)).not.toHaveProperty("good_price_for_area");
    expect(noteFacts(notes.get(3)!)).not.toHaveProperty("good_price_for_area");
    expect(noteFacts(notes.get(3)!)).toHaveProperty("far_below_area");
  });
});
