// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

const { scoreCandidate } = await import("@/components/agent/rank");
const { EMPTY_REQUIREMENTS } = await import("@/components/agent/requirements");

const home = (over = {}) => ({
  id: 1, hostId: "h", title: "2-bedroom in Kimironko", rentPeriod: "MONTHLY" as const, pricePerNight: null, priceMonth: 150_000, monthlyDiscount: null, cleaningFee: null,
  bedrooms: 2, guestCount: 4, district: "GASABO", averageRating: null, numberOfReviews: null, confirmedAt: null, ...over,
});
const r = { ...EMPTY_REQUIREMENTS, stay: "long" as const, maxPrice: 180_000 };
const now = new Date("2026-11-30T12:00:00Z");

describe("broker tier as a ranking boost", () => {
  it("gold +6, silver +3, bronze and unrated +0", () => {
    const s = (tier: "gold" | "silver" | "bronze" | null | undefined) => scoreCandidate(home({ brokerTier: tier }), r, 0, now)!.score;
    const none = s(undefined);
    expect(s(null)).toBe(none);
    expect(s("bronze")).toBe(none);
    expect(s("silver")).toBeCloseTo(none + 3, 5);
    expect(s("gold")).toBeCloseTo(none + 6, 5);
  });
  it("never outranks a broker-confirmed free home", () => {
    const confirmed = scoreCandidate(home({ confirmedAt: now }), r, 0, now)!.score;
    const gold = scoreCandidate(home({ brokerTier: "gold" }), r, 0, now)!.score;
    expect(confirmed).toBeGreaterThan(gold);
  });
});
