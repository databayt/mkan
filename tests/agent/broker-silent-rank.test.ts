// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

const { answeringFirst, rankCandidates } = await import("@/components/agent/rank");
const { silentHomes, SILENT_HOME_ASKS } = await import("@/components/agent/broker-rank");
const { EMPTY_REQUIREMENTS } = await import("@/components/agent/requirements");

const home = (over = {}) => ({
  id: 1, hostId: "h", title: "2-bedroom in Kimironko", rentPeriod: "MONTHLY" as const, pricePerNight: null, priceMonth: 150_000, monthlyDiscount: null, cleaningFee: null,
  bedrooms: 2, guestCount: 4, district: "GASABO", averageRating: null, numberOfReviews: null, confirmedAt: null, ...over,
});
const r = { ...EMPTY_REQUIREMENTS, stay: "long" as const, maxPrice: 180_000 };
const now = new Date("2026-12-05T12:00:00Z");

describe("homes from brokers who answer come first (2026-12-05)", () => {
  it("a home is silent only when every one of its brokers was asked 3+ times and answered none", () => {
    const byHome = new Map([
      [1, ["mute"]],
      [2, ["mute", "talks"]],
      [3, ["new"]],
      [4, []],
      [5, ["twice"]],
      [6, ["mute"]],
    ]);
    const stats = new Map([
      ["mute", { asked: SILENT_HOME_ASKS, answered: 0 }],
      ["talks", { asked: 5, answered: 1 }],
      ["twice", { asked: 2, answered: 0 }],
    ]);
    expect([...silentHomes(byHome, stats)].sort()).toEqual([1, 6]);
  });

  it("answeringFirst is a stable partition: silent homes go last, each side keeps its order", () => {
    const list = [{ id: 1, s: true }, { id: 2, s: false }, { id: 3, s: true }, { id: 4, s: false }];
    expect(answeringFirst(list, (x) => x.s).map((x) => x.id)).toEqual([2, 4, 1, 3]);
  });

  it("a better-fitting home from a silent broker is listed after a poorer one from a broker who answers, and not hidden", () => {
    const pool = (silent: boolean) => [home({ id: 10, brokerSilent: silent }), home({ id: 11, priceMonth: 179_000 })];
    // Same two homes: without the flag the cheaper-fit one leads; with it the other goes second, still listed.
    expect(rankCandidates(pool(false), r, 6, now).ranked.map((x) => x.id)).toEqual([10, 11]);
    expect(rankCandidates(pool(true), r, 6, now).ranked.map((x) => x.id)).toEqual([11, 10]);
  });

  it("a broker-confirmed free home and the tenant's pinned home keep their place", () => {
    const confirmed = home({ id: 20, brokerSilent: true, confirmedAt: new Date(now.getTime() - 3_600_000) });
    const other = home({ id: 21 });
    expect(rankCandidates([confirmed, other], r, 6, now).ranked[0]!.id).toBe(20);
    const pinned = rankCandidates([home({ id: 30, brokerSilent: true }), home({ id: 31 })], r, 6, now, 30);
    expect(pinned.ranked[0]!.id).toBe(30);
  });
});
