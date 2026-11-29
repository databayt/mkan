import { describe, expect, it } from "vitest";
import { weeklyBrokerMessage } from "@/lib/trust/broker-message-pure";
import {
  answerRate, honestRate, nextLever, ratingOf, scoreBroker, speedOf, tierRankPoints, TIER_RANK_POINTS, type BrokerStats,
} from "@/lib/trust/broker-score-pure";
import { bestTier } from "@/lib/trust/broker-stats";
import { CHECKED_HOURS, isCheckedRecently } from "@/lib/trust/trust-pure";

const base: BrokerStats = { asked: 10, answered: 8, yes: 5, yesThenTaken: 0, replyMinutes: 60, ratingN: 0, ratingAvg: null };

describe("the four measures and their minimum samples", () => {
  it("answer rate is Laplace-smoothed and needs 3 asks", () => {
    expect(answerRate(8, 10)).toBeCloseTo(0.75, 10);
    expect(answerRate(2, 2)).toBeNull();
    expect(answerRate(0, 3)).toBeCloseTo(0.2, 10);
  });
  it("honest availability needs 2 yeses and punishes a yes that became taken", () => {
    expect(honestRate(5, 0)).toBeCloseTo(6 / 7, 10);
    expect(honestRate(5, 2)).toBeCloseTo(4 / 7, 10);
    expect(honestRate(1, 1)).toBeNull();
    expect(honestRate(2, 9)).toBeCloseTo(1 / 4, 10);
  });
  it("speed is 1 at an hour or faster, 0 at a day or slower, on a log scale", () => {
    expect(speedOf(30)).toBe(1);
    expect(speedOf(60)).toBe(1);
    expect(speedOf(1440)).toBe(0);
    expect(speedOf(5000)).toBe(0);
    expect(speedOf(240)).toBeCloseTo(1 - Math.log(4) / Math.log(24), 10);
    expect(speedOf(null)).toBeNull();
  });
  it("ratings are shrunk toward 3.5 and need 3", () => {
    expect(ratingOf(2, 5)).toBeNull();
    expect(ratingOf(3, 5)).toBeCloseTo(((3 * 5 + 3 * 3.5) / 6 - 1) / 4, 10);
    expect(ratingOf(300, 5)).toBeGreaterThan(0.99);
  });
});

describe("score and tier", () => {
  it("hand-computed: 8 of 10, 5 yeses all kept, 1 h => 84, gold", () => {
    // (0.35*0.75 + 0.30*(6/7) + 0.15*1) / 0.80
    const s = scoreBroker(base);
    expect(s.score).toBe(84);
    expect(s.tier).toBe("gold");
  });
  it("hand-computed: slow and two yeses went taken => 65, silver", () => {
    const stats = { ...base, yesThenTaken: 2, replyMinutes: 240 };
    const s = scoreBroker(stats);
    expect(s.score).toBe(65);
    expect(s.tier).toBe("silver");
    expect(nextLever(stats, s)).toBe("mark_taken");
  });
  it("renormalises over the measures that have data", () => {
    const s = scoreBroker({ asked: 4, answered: 4, yes: 0, yesThenTaken: 0, replyMinutes: null, ratingN: 0, ratingAvg: null });
    expect(s.parts).toMatchObject({ answer: 5 / 6, honest: null, speed: null, rating: null });
    expect(s.score).toBe(83);
    // a high score is not gold without the evidence
    expect(s.tier).toBe("bronze");
  });
  it("not rated under 3 asks, whatever else is known", () => {
    expect(scoreBroker({ ...base, asked: 2, answered: 2 })).toMatchObject({ score: null, tier: null });
  });
  it("gold needs 10 asks and 3 yeses; silver needs 5 asks", () => {
    expect(scoreBroker({ ...base, asked: 8, answered: 8 }).tier).toBe("silver");
    expect(scoreBroker({ ...base, yes: 2 }).tier).toBe("silver");
    expect(scoreBroker({ ...base, asked: 4, answered: 4 }).tier).toBe("bronze");
  });
  it("a silent broker is bronze, never negative", () => {
    const s = scoreBroker({ asked: 10, answered: 0, yes: 0, yesThenTaken: 0, replyMinutes: null, ratingN: 0, ratingAvg: null });
    expect(s.tier).toBe("bronze");
    expect(s.score).toBe(8);
  });
});

describe("the ranking boost stays modest", () => {
  it("gold +6, silver +3, none 0 — far under a confirmed-free home (+20)", () => {
    expect(tierRankPoints("gold")).toBe(6);
    expect(tierRankPoints("silver")).toBe(3);
    expect(tierRankPoints("bronze")).toBe(0);
    expect(tierRankPoints(null)).toBe(0);
    expect(Math.max(...Object.values(TIER_RANK_POINTS))).toBeLessThan(20 / 3);
  });
  it("a home with several brokers takes the best tier", () => {
    const byUser = new Map([["a", "bronze"], ["b", "gold"], ["c", "silver"]] as const);
    expect(bestTier(["a", "c"], { byUser })).toBe("silver");
    expect(bestTier(["a", "b", "c"], { byUser })).toBe("gold");
    expect(bestTier(["x"], { byUser })).toBeNull();
  });
});

describe("weekly broker message (a draft; never sent here)", () => {
  const week = { asked: 10, answered: 8, viewings: 2 };
  it("silver in English names the one lever", () => {
    const stats = { ...base, answered: 10, yesThenTaken: 0, replyMinutes: 480, yes: 3 };
    const m = weeklyBrokerMessage("en", week, stats)!;
    expect(m).toContain("You answered 8 of 10, 2 viewings.");
    expect(m).toMatch(/Silver\./);
    expect(m).toMatch(/Answer within 1 h to reach Gold\./);
  });
  it("gold is thanked, not asked for more", () => {
    expect(weeklyBrokerMessage("en", week, base)).toMatch(/Gold\. Your homes lead the list/);
  });
  it("a broker with too little data is told so, with no tier", () => {
    const m = weeklyBrokerMessage("en", { asked: 1, answered: 1, viewings: 0 }, { ...base, asked: 1, answered: 1 })!;
    expect(m).toMatch(/Not rated yet/);
    expect(m).not.toMatch(/Gold|Silver|Bronze/);
  });
  it("nothing to say with no asks that week", () => {
    expect(weeklyBrokerMessage("en", { asked: 0, answered: 0, viewings: 0 }, base)).toBeNull();
  });
  it("speaks the broker's language", () => {
    const stats = { ...base, answered: 10, replyMinutes: 480, yes: 3 };
    expect(weeklyBrokerMessage("rw", week, stats)).toMatch(/Wasubije 8 muri 10/);
    expect(weeklyBrokerMessage("fr", week, stats)).toMatch(/répondu à 8 demandes sur 10/);
    expect(weeklyBrokerMessage("ar", week, stats)).toMatch(/ردّيت على 8 من 10/);
    expect(weeklyBrokerMessage("sw", week, stats)).toMatch(/Ulijibu 8 kati ya 10/);
  });
});

describe("Checked today", () => {
  const now = new Date("2026-11-30T12:00:00Z");
  it("is true for a broker's yes inside 72 h, false after, false with none, false in the future", () => {
    expect(CHECKED_HOURS).toBe(72);
    expect(isCheckedRecently(new Date("2026-11-28T13:00:00Z"), now)).toBe(true);
    expect(isCheckedRecently(new Date("2026-11-27T11:59:00Z"), now)).toBe(false);
    expect(isCheckedRecently(null, now)).toBe(false);
    expect(isCheckedRecently(new Date("2026-12-01T00:00:00Z"), now)).toBe(false);
    expect(isCheckedRecently("garbage", now)).toBe(false);
  });
});
