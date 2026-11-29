import { describe, expect, it } from "vitest";
import { cleanListings, dedupKey, toCsv, USD_TO_RWF, type RawListing } from "@/lib/pricing/clean-pure";

let n = 1;
const raw = (o: Partial<RawListing>): RawListing => ({
  id: n++, code: null, priceMonth: 300_000, currency: "RWF", bedrooms: 2, bathrooms: 1, furnished: null, propertyType: "Apartment",
  title: "2-bedroom apartment in Remera", description: "", postedDate: null, createdAt: "2026-11-01T00:00:00Z", source: "TIKTOK",
  lostReason: null, isPublished: true, hostId: "h1", lat: -1.95, lng: 30.1, sector: "gasabo/remera", neighbourhood: null, zoneKey: "KIGALI_GASABO", ...o,
});

describe("cleanListings", () => {
  it("drops sale prices, nightly ads, price bands and sub-floor prices, counting each rule", () => {
    const { rows, report } = cleanListings([
      raw({}),
      raw({ priceMonth: 90_000_000, title: "3-bedroom house for sale" }),
      raw({ title: "Affordable Airbnb stay in Remera", priceMonth: 36_250 }),
      raw({ title: "Furnished rooms from 20k in Kigali", priceMonth: 20_000 }),
      raw({ title: "Shop for rent in Gikondo main road", priceMonth: 350_000 }),
      raw({ priceMonth: 5_000, title: "Room in Remera" }),
      raw({ priceMonth: null }),
    ]);
    const by = Object.fromEntries(report.steps.map((s) => [s.rule, s.dropped]));
    expect(by).toMatchObject({ "no-price": 1, "nightly-ad": 1, "non-residential": 1, "price-range-ad": 1, "for-sale": 1, "too-low": 1, duplicate: 0 });
    expect(rows).toHaveLength(1);
    expect(report.kept).toBe(1);
  });
  it("converts USD at the fixed rate", () => {
    const { rows, report } = cleanListings([raw({ currency: "USD", priceMonth: 400 })]);
    expect(rows[0]!.price).toBe(400 * USD_TO_RWF);
    expect(report.usdConverted).toBe(1);
  });
  it("keeps the newest of a re-posted home (same type, beds, place, price in one ~5% bin)", () => {
    const { rows, report } = cleanListings([
      raw({ id: 1, createdAt: "2026-11-01T00:00:00Z", priceMonth: 310_000, hostId: "a" }),
      raw({ id: 2, createdAt: "2026-11-10T00:00:00Z", priceMonth: 312_000, hostId: "b" }),
      raw({ id: 3, createdAt: "2026-11-05T00:00:00Z", priceMonth: 450_000, hostId: "b" }),
    ]);
    expect(rows.map((r) => r.id).sort()).toEqual([2, 3]);
    expect(report.steps.find((s) => s.rule === "duplicate")!.dropped).toBe(1);
    expect(rows.find((r) => r.id === 2)!.dupGroupSize).toBe(2);
  });
  it("infers the unit type from the title, imputes beds, flags outliers without deleting them", () => {
    const base = Array.from({ length: 12 }, (_, i) => raw({ id: 100 + i, priceMonth: 300_000 + i * 20_000, hostId: `h${i}`, createdAt: `2026-11-${String(i + 1).padStart(2, "0")}T00:00:00Z` }));
    const odd = raw({ id: 200, priceMonth: 20_000, hostId: "x", title: "2-bedroom apartment in Remera cheap" });
    const k = raw({ id: 6972, title: "1-room house with bathroom in Gikondo", propertyType: "Villa", bedrooms: null, priceMonth: 70_000, sector: "kicukiro/gikondo", hostId: "k" });
    const { rows } = cleanListings([...base, odd, k]);
    expect(rows.find((r) => r.id === 6972)!.unitType).toBe("room");
    expect(rows.find((r) => r.id === 6972)!.beds).toBe(1);
    const o = rows.find((r) => r.id === 200)!;
    expect(o.outlier).toBe(1);
    expect(o.cellZ!).toBeLessThan(-2.5);
  });
  it("csv escapes commas and quotes", () => {
    const { rows } = cleanListings([raw({ title: 'House, "nice", Remera' })]);
    expect(toCsv(rows)).toContain('"House, ""nice"", Remera"');
  });
  it("dedupKey groups a 5% price band", () => {
    const a = { beds: 2, unitType: "apartment", district: "gasabo", sector: "gasabo/remera", neighbourhood: "", hostId: "h" };
    expect(dedupKey({ ...a, price: 310_000 })).toBe(dedupKey({ ...a, price: 312_000 }));
    expect(dedupKey({ ...a, price: 300_000 })).not.toBe(dedupKey({ ...a, price: 400_000 }));
  });
});
