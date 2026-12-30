/**
 * Fresh ads first, and who is worth a pre-verify ask (recency-pure.ts, 2026-11-29): 0 of 27 asks said "available"
 * because the median home was ~10 days old and many brokers never answered.
 */
import { describe, expect, it } from "vitest";
import { ghostPoints, GHOST_POINTS, homeBrokerQuality, neverAnswers, noFreshToAsk, outsideTitle, preverifyTargets, widenedTargets, recencyPoints, type HomeBrokerQuality } from "@/components/agent/recency-pure";
import { rankCandidates, type Candidate } from "@/components/agent/rank";
import { EMPTY_REQUIREMENTS, type Requirements } from "@/components/agent/requirements";

const now = new Date("2026-11-29T10:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);
const req: Requirements = { ...EMPTY_REQUIREMENTS, stay: "long", maxPrice: 150_000 };
const home = (over: Partial<Candidate>): Candidate =>
  ({ id: 1, hostId: "h", rentPeriod: "MONTHLY", priceMonth: 130_000, pricePerNight: null, monthlyDiscount: null, cleaningFee: null, bedrooms: 1, guestCount: 2, district: "Gasabo", averageRating: null, numberOfReviews: null, confirmedAt: null, latitude: -1.953, longitude: 30.093, ...over }) as Candidate;

describe("recency points", () => {
  it("≤3 days strong, 4–7 mild, 8–14 none, >14 strongly negative, unknown neutral", () => {
    expect(recencyPoints(daysAgo(1), now)).toBeGreaterThan(recencyPoints(daysAgo(5), now));
    expect(recencyPoints(daysAgo(5), now)).toBeGreaterThan(0);
    expect(recencyPoints(daysAgo(10), now)).toBe(0);
    expect(recencyPoints(daysAgo(20), now)).toBeLessThan(0);
    expect(recencyPoints(null, now)).toBe(0);
    expect(recencyPoints("not a date", now)).toBe(0);
    expect(recencyPoints(daysAgo(3), now)).toBe(recencyPoints(daysAgo(0), now));
  });
});

describe("ranking by the ad's age", () => {
  it("a 2-day-old home beats an equivalent 10-day-old one, which still beats a 30-day-old one", () => {
    const ranked = rankCandidates([home({ id: 10, hostId: "a", adAt: daysAgo(10) }), home({ id: 2, hostId: "b", adAt: daysAgo(2) }), home({ id: 30, hostId: "c", adAt: daysAgo(30) })], req, 6, now).ranked;
    expect(ranked.map((x) => x.id)).toEqual([2, 10, 30]);
  });

  it("one home posted twice keeps its freshest ad", () => {
    const ranked = rankCandidates([home({ id: 1, adAt: daysAgo(12) }), home({ id: 2, adAt: daysAgo(1) })], req, 6, now).ranked;
    expect(ranked.map((x) => x.id)).toEqual([2]);
  });

  it("a stale home is still eligible when nothing fresher fits", () => {
    const ranked = rankCandidates([home({ id: 30, adAt: daysAgo(30) })], req, 6, now).ranked;
    expect(ranked.map((x) => x.id)).toEqual([30]);
  });

  it("a stale home loses to a fresh one even when it fits the budget a little better", () => {
    const ranked = rankCandidates([home({ id: 1, hostId: "a", priceMonth: 127_500, adAt: daysAgo(20) }), home({ id: 2, hostId: "b", priceMonth: 110_000, adAt: daysAgo(1) })], req, 6, now).ranked;
    expect(ranked[0]!.id).toBe(2);
  });
});

const q = (over: Partial<HomeBrokerQuality> = {}): HomeBrokerQuality => ({ hasBroker: true, allSilent: false, rate: 0.5, ...over });

describe("who is a pre-verify target", () => {
  it("a broker asked 3 times with no answer is never a target", () => {
    expect(neverAnswers({ askedLong: 3, answeredLong: 0 })).toBe(true);
    expect(neverAnswers({ askedLong: 2, answeredLong: 0 })).toBe(false);
    expect(neverAnswers({ askedLong: 9, answeredLong: 1 })).toBe(false);
    const items = [{ id: 1, adAt: daysAgo(1) }, { id: 2, adAt: daysAgo(2) }, { id: 3, adAt: daysAgo(3) }];
    const quality = new Map([[1, q({ allSilent: true, rate: 0.1 })], [2, q()], [3, q()]]);
    expect(preverifyTargets(items, quality, now, 2).map((x) => x.id)).toEqual([2, 3]);
    expect(preverifyTargets([items[0]!], quality, now, 2)).toEqual([]);
  });

  it("a home with one silent broker and one who answers is still askable, on the one who answers", () => {
    const quality = homeBrokerQuality([
      { asked: 4, answered: 0, askedLong: 4, answeredLong: 0 },
      { asked: 4, answered: 3, askedLong: 4, answeredLong: 3 },
    ]);
    expect(quality.allSilent).toBe(false);
    expect(quality.rate).toBeCloseTo(4 / 6);
    expect(homeBrokerQuality([{ asked: 3, answered: 0, askedLong: 3, answeredLong: 0 }]).allSilent).toBe(true);
    expect(homeBrokerQuality([]).hasBroker).toBe(false);
  });

  it("fresh first, then the broker who answers more; a confirmed home keeps the front", () => {
    const items = [
      { id: 1, adAt: daysAgo(12) },
      { id: 2, adAt: daysAgo(1) },
      { id: 3, adAt: daysAgo(2) },
      { id: 4, adAt: daysAgo(12), availability: "confirmed" },
    ];
    const quality = new Map([[1, q({ rate: 0.9 })], [2, q({ rate: 0.3 })], [3, q({ rate: 0.8 })], [4, q()]]);
    expect(preverifyTargets(items, quality, now, 3).map((x) => x.id)).toEqual([4, 3, 2]);
  });

  it("a day-old home with a so-so broker beats a stale one whose broker answers", () => {
    const quality = new Map([[1, q({ rate: 0.95 })], [2, q({ rate: 0.4 })]]);
    expect(preverifyTargets([{ id: 1, adAt: daysAgo(25) }, { id: 2, adAt: daysAgo(1) }], quality, now, 1).map((x) => x.id)).toEqual([2]);
  });

  it("keeps the ranking's order on a tie and when nothing is known", () => {
    const items = [{ id: 7 }, { id: 8 }, { id: 9 }];
    expect(preverifyTargets(items, new Map(), now, 2).map((x) => x.id)).toEqual([7, 8]);
  });
});

describe("ghostPoints", () => {
  it("demotes an ad over 21 days old with no yes in the last 7 days", () => {
    expect(ghostPoints(daysAgo(30), null, now)).toBe(GHOST_POINTS);
    expect(ghostPoints(daysAgo(30), daysAgo(10), now)).toBe(GHOST_POINTS);
  });
  it("spares a recent ad, a recently confirmed one, and an unknown date", () => {
    expect(ghostPoints(daysAgo(20), null, now)).toBe(0);
    expect(ghostPoints(daysAgo(30), daysAgo(2), now)).toBe(0);
    expect(ghostPoints(null, null, now)).toBe(0);
  });
  it("stays small next to the stale penalty", () => {
    expect(Math.abs(GHOST_POINTS)).toBeLessThan(25);
  });
});

describe("a broker who answers is asked first", () => {
  const at = new Date("2026-12-12T10:00:00Z");
  const ago = (d: number) => new Date(at.getTime() - d * 86_400_000);
  const signal = (answered: number, asked: number) => ({ asked, answered, askedLong: asked, answeredLong: answered });

  it("their fresh ad comes before a newer one of a broker never heard from, not an older ad before a fresh one", () => {
    const quality = new Map([
      [1, homeBrokerQuality([signal(0, 0)], "new")],
      [2, homeBrokerQuality([signal(1, 2)], "answers")],
      [3, homeBrokerQuality([signal(3, 3)], "old")],
    ]);
    const items = [{ id: 1, adAt: ago(0) }, { id: 2, adAt: ago(3) }, { id: 3, adAt: ago(30) }];
    expect(preverifyTargets(items, quality, at, 2).map((x) => x.id)).toEqual([2, 1]);
    // Five days old is no longer fresh: the new ad is asked about first.
    expect(preverifyTargets([items[0]!, { id: 2, adAt: ago(5) }], quality, at, 1).map((x) => x.id)).toEqual([1]);
  });

  it("not while the outbox holds them", () => {
    expect(homeBrokerQuality([{ ...signal(1, 1), held: true }], "b").answers).toBeUndefined();
  });
});

describe("pre-verify asks a fresh home first, whatever its broker's rate", () => {
  it("a 2-day-old home of a 20% broker comes before a 6-day-old home of a 90% broker", () => {
    const q = new Map<number, HomeBrokerQuality>([
      [1, { hasBroker: true, allSilent: false, rate: 0.2, brokerId: "a" }],
      [2, { hasBroker: true, allSilent: false, rate: 0.9, brokerId: "b" }],
    ]);
    const items = [{ id: 2, adAt: daysAgo(6) }, { id: 1, adAt: daysAgo(2) }];
    expect(preverifyTargets(items, q, now, 2).map((x) => x.id)).toEqual([1, 2]);
  });
});

describe("pre-verify when the neighbourhood has only old ads", () => {
  const now = new Date("2026-12-30T12:00:00Z");
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);
  const q = (brokerId: string, allSilent = false): HomeBrokerQuality => ({ hasBroker: true, allSilent, rate: 0.5, brokerId });
  const own = [{ id: 1, adAt: daysAgo(64) }, { id: 2, adAt: daysAgo(59) }, { id: 3, adAt: daysAgo(30) }];
  const quality = new Map([[1, q("a")], [2, q("b")], [3, q("c")], [4, q("d")], [5, q("e")], [6, q("a")], [7, q("f", true)]]);

  it("is wanted only when no fresh home of the tenant's own can be asked", () => {
    expect(noFreshToAsk(own, quality, now)).toBe(true);
    expect(noFreshToAsk([...own, { id: 4, adAt: daysAgo(2) }], quality, now)).toBe(false);
    expect(noFreshToAsk([...own, { id: 7, adAt: daysAgo(2) }], quality, now)).toBe(true);
    expect(noFreshToAsk([...own, { id: 4, adAt: daysAgo(2), availability: "confirmed" }], quality, now)).toBe(true);
  });

  it("keeps one ask where they asked and gives the rest to fresh homes of the district, one per broker", () => {
    const wider = [{ id: 6, adAt: daysAgo(1) }, { id: 7, adAt: daysAgo(1) }, { id: 4, adAt: daysAgo(2) }, { id: 5, adAt: daysAgo(20) }];
    const got = widenedTargets(own, wider, quality, now, 3).map((x) => x.id);
    // 6 is the first home's broker, 7's broker is silent, 5 is old: only 4 is left, and no second old ad is asked.
    expect(got).toEqual([1, 4]);
  });

  it("leaves the tenant's own targets as they were when the district has nothing fresh either", () => {
    expect(widenedTargets(own, [{ id: 5, adAt: daysAgo(20) }], quality, now, 3)).toEqual(preverifyTargets(own, quality, now, 3));
  });
});

describe("the name of a home checked outside the neighbourhood", () => {
  it("says so in the tenant's language", () => {
    expect(outsideTitle("2 rooms", "en", "Gikondo")).toBe("2 rooms (outside Gikondo)");
    expect(outsideTitle("2 chambres", "fr", "Gikondo")).toBe("2 chambres (hors de Gikondo)");
  });
});
