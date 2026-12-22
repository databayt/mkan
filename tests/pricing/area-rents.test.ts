import { describe, expect, it } from "vitest";
import { areaRents, quantile } from "@/lib/pricing/area-rents-pure";

const homes = (zone: string, bedrooms: number, rents: number[]) => rents.map((rent) => ({ zone, bedrooms, rent }));

describe("area rents", () => {
  it("reads a value between two neighbours", () => {
    expect(quantile([100, 200], 0.5)).toBe(150);
    expect(quantile([1, 2, 3], 0.5)).toBe(2);
  });

  it("gives the middle and the middle half, rounded to 10,000", () => {
    const { all } = areaRents(homes("a", 2, [500_000, 300_000, 404_000, 900_000, 700_000]));
    expect(all[2]).toEqual({ count: 5, low: 400_000, middle: 500_000, high: 700_000 });
  });

  it("says nothing about an area with too few homes, but still counts them for the city", () => {
    const r = areaRents([...homes("big", 1, [1e5, 2e5, 3e5, 4e5, 5e5]), ...homes("small", 1, [9e5])]);
    expect(r.areas.map((a) => a.zone)).toEqual(["big"]);
    expect(r.all[1]?.count).toBe(6);
  });

  it("is empty with no homes", () => {
    expect(areaRents([])).toEqual({ all: {}, areas: [] });
  });
});
