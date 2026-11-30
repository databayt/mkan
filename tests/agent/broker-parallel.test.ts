/**
 * Supply, 2026-11-30: stop dead ends from silent brokers. Up to three homes are asked at once (different brokers each),
 * a broker whose last two asks went unanswered drops, and a yes from the last 72 hours leads.
 */
import { describe, expect, it } from "vitest";
import { answerStats, brokerTier, rankBrokers, type AskRow, type BrokerSignal } from "@/components/agent/broker-rank";
import { confirmedRecently, confirmedRecentPoints, homeBrokerQuality, preverifyTargets, type HomeBrokerQuality } from "@/components/agent/recency-pure";
import { rankCandidates, type Candidate } from "@/components/agent/rank";
import { EMPTY_REQUIREMENTS } from "@/components/agent/requirements";

const now = new Date("2026-11-30T10:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
const sig = (s: Partial<BrokerSignal> = {}): BrokerSignal => ({ asked: 0, answered: 0, askedLong: 0, answeredLong: 0, ...s });
const ask = (brokerUserId: string, hours: number, status: string, answered = false): AskRow => ({
  brokerUserId,
  status,
  channel: "whatsapp",
  sentAt: hoursAgo(hours),
  respondedAt: answered ? hoursAgo(hours - 1) : null,
  createdAt: hoursAgo(hours),
});

describe("a broker who did not answer the last two asks drops", () => {
  it("flags two ripe unanswered asks, not one, not a fresh one, not an answered one", () => {
    const stats = answerStats(
      [
        ask("a", 72, "SENT"), ask("a", 48, "SENT"),
        ask("b", 72, "AVAILABLE", true), ask("b", 48, "SENT"),
        ask("c", 72, "SENT"), ask("c", 3, "SENT"),
        ask("d", 48, "SENT"),
      ],
      now,
    );
    expect(stats.get("a")?.lastTwoSilent).toBe(true);
    expect(stats.get("b")?.lastTwoSilent).toBeUndefined();
    expect(stats.get("c")?.lastTwoSilent).toBeUndefined(); // the 3-hour-old ask has had no day yet
    expect(stats.get("d")?.lastTwoSilent).toBeUndefined();
  });
  it("sits behind a broker who answers, but ahead of one who never does", () => {
    const list = [
      { id: "quiet", s: sig({ asked: 3, answered: 1, askedLong: 3, answeredLong: 1, lastTwoSilent: true }) },
      { id: "never", s: sig({ asked: 3, answered: 0, askedLong: 3, answeredLong: 0 }) },
      { id: "answers", s: sig({ asked: 3, answered: 2, askedLong: 3, answeredLong: 2 }) },
    ];
    expect(brokerTier(list[0]!.s)).toBe(1);
    expect(rankBrokers(list, (x) => x.s, now).map((x) => x.id)).toEqual(["answers", "quiet", "never"]);
  });
  it("halves the rate of a home whose only broker went quiet", () => {
    const q = homeBrokerQuality([sig({ asked: 2, answered: 0, lastTwoSilent: true })], "u1");
    const ok = homeBrokerQuality([sig({ asked: 2, answered: 0 })], "u1");
    expect(q.rate).toBeCloseTo(ok.rate / 2);
    expect(q.brokerId).toBe("u1");
  });
});

describe("three homes are asked at once, each of a different broker", () => {
  const q = (brokerId: string, rate = 0.5): HomeBrokerQuality => ({ hasBroker: true, allSilent: false, rate, brokerId });
  const adAt = hoursAgo(24);
  it("asks up to n homes of distinct brokers; a second home of the same broker is skipped for the next", () => {
    const items = [1, 2, 3, 4].map((id) => ({ id, adAt, availability: "unconfirmed" }));
    const quality = new Map([[1, q("a")], [2, q("a")], [3, q("b")], [4, q("c")]]);
    expect(preverifyTargets(items, quality, now, 3).map((x) => x.id)).toEqual([1, 3, 4]);
  });
  it("keeps a confirmed home without spending a broker's ask, and a yes under 72 hours leads", () => {
    const items = [
      { id: 1, adAt, availability: "unconfirmed" },
      { id: 2, adAt, availability: "confirmed", confirmedAt: hoursAgo(100) },
      { id: 3, adAt, availability: "confirmed", confirmedAt: hoursAgo(10) },
    ];
    expect(preverifyTargets(items, new Map(), now, 3).map((x) => x.id)).toEqual([3, 2, 1]);
  });
  it("homes with no broker id are not de-duplicated", () => {
    const items = [1, 2, 3].map((id) => ({ id, adAt, availability: "unconfirmed" }));
    expect(preverifyTargets(items, new Map(), now, 3)).toHaveLength(3);
  });
});

describe("a yes from the last 72 hours ranks first", () => {
  it("is recent only inside 72 hours", () => {
    expect(confirmedRecently(hoursAgo(71), now)).toBe(true);
    expect(confirmedRecently(hoursAgo(73), now)).toBe(false);
    expect(confirmedRecently(null, now)).toBe(false);
    expect(confirmedRecentPoints(hoursAgo(1), now)).toBeGreaterThan(0);
    expect(confirmedRecentPoints(hoursAgo(200), now)).toBe(0);
  });
  it("lifts a 72h-confirmed home above a better-looking, older-confirmed one", () => {
    const home = (id: number, confirmedAt: Date): Candidate =>
      ({ id, hostId: `h${id}`, rentPeriod: "MONTHLY", priceMonth: 130_000, pricePerNight: null, monthlyDiscount: null, cleaningFee: null, bedrooms: 1, guestCount: 2, district: "Gasabo", averageRating: null, numberOfReviews: null, confirmedAt, latitude: -1.953, longitude: 30.093 }) as Candidate;
    const req = { ...EMPTY_REQUIREMENTS, stay: "long" as const, maxPrice: 150_000 };
    // The older yes is listed first and ties on everything else: only the 72-hour bonus separates them.
    const ranked = rankCandidates([home(1, hoursAgo(100)), home(2, hoursAgo(5))], req, 6, now).ranked;
    expect(ranked.map((x) => x.id)).toEqual([2, 1]);
  });
});
