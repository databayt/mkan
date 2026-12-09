/** The Kun app's Mkan tabs (kun#317, machine#122): the masking and the shaping of the three feeds. */
import { describe, expect, it } from "vitest";
import { buildLadder, type LadderInput } from "@/lib/monetize/ladder-pure";
import { firstName, kigaliDayStart, kigaliTime, maskPhone, shapeBrokers, shapeFunnel, shapeViewings, tokenOk, MAX_SILENT, type AskFact } from "@/lib/monetize/machine-feed-pure";

const NOW = new Date("2026-12-09T12:00:00Z"); // 14:00 in Kigali
const hAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

describe("tokenOk", () => {
  const t = "a-long-shared-secret-1234";
  it("opens only on the exact bearer", () => {
    expect(tokenOk(`Bearer ${t}`, t)).toBe(true);
    expect(tokenOk(`Bearer ${t}x`, t)).toBe(false);
    expect(tokenOk(null, t)).toBe(false);
  });
  it("stays closed when the token is unset or short", () => {
    expect(tokenOk("Bearer ", undefined)).toBe(false);
    expect(tokenOk("Bearer abc", "abc")).toBe(false);
  });
});

describe("masking", () => {
  it("keeps three digits of a phone, nothing else", () => {
    expect(maskPhone("+250 788 123 456")).toBe("•••456");
    expect(maskPhone("12")).toBe("");
    expect(maskPhone(null)).toBe("");
  });
  it("keeps a first name only", () => {
    expect(firstName("  Eric Mugisha ")).toBe("Eric");
    expect(firstName("@broker_k")).toBe("broker_k");
    expect(firstName(null)).toBe("");
  });
});

describe("Kigali days", () => {
  it("is UTC+2", () => {
    expect(kigaliTime(new Date("2026-12-09T05:30:00Z"))).toBe("07:30");
    expect(kigaliDayStart(NOW).toISOString()).toBe("2026-12-08T22:00:00.000Z");
    expect(kigaliDayStart(new Date("2026-12-09T23:30:00Z")).toISOString()).toBe("2026-12-09T22:00:00.000Z");
  });
});

describe("shapeViewings", () => {
  const v = (at: string, over = {}) => ({ at: new Date(at), listingId: 7, title: "Two rooms", area: "Kimihurura", brokerName: "Eric Mugisha", tenantPhone: "+250788123456", ...over });
  it("keeps today and tomorrow in order, masked, and drops the rest", () => {
    const f = shapeViewings([v("2026-12-10T08:00:00Z"), v("2026-12-09T07:00:00Z"), v("2026-12-11T08:00:00Z"), v("2026-12-08T10:00:00Z")], NOW);
    expect(f.rows.map((r) => [r.day, r.time])).toEqual([["today", "09:00"], ["tomorrow", "10:00"]]);
    expect(f.rows[0]).toMatchObject({ broker: "Eric", tenant: "•••456", area: "Kimihurura", home: "Two rooms" });
    expect(JSON.stringify(f)).not.toContain("788123");
  });
  it("falls back to the home number when the title is empty", () => {
    expect(shapeViewings([v("2026-12-09T07:00:00Z", { title: "", tenantPhone: null })], NOW).rows[0]).toMatchObject({ home: "K7", tenant: "" });
  });
});

describe("shapeBrokers", () => {
  const a = (over: Partial<AskFact> = {}): AskFact => ({ listingId: 1, title: "Home", brokerName: "Jean Bosco", askedAt: hAgo(30), status: "PENDING", respondedAt: null, ...over });
  it("keeps only unanswered asks past the silent hour, longest first", () => {
    const f = shapeBrokers([a({ askedAt: hAgo(30) }), a({ askedAt: hAgo(50), title: "Old" }), a({ askedAt: hAgo(5) }), a({ respondedAt: hAgo(1) }), a({ status: "AVAILABLE" }), a({ askedAt: hAgo(24 * 20) }), a({ askedAt: null })], NOW, 24);
    expect(f.rows.map((r) => [r.home, r.hours])).toEqual([["Old", 50], ["Home", 30]]);
    expect(f.rows[0]!.broker).toBe("Jean");
  });
  it("caps at 30", () => {
    expect(shapeBrokers(Array.from({ length: 80 }, (_, i) => a({ listingId: i, askedAt: hAgo(25 + i % 40) })), NOW, 24).rows).toHaveLength(MAX_SILENT);
  });
});

describe("shapeFunnel", () => {
  const input: LadderInput = { now: NOW.getTime(), tasks: [], calls: [], requests: [], slots: [], visits: [], deals: [], typicalRentRwf: 600_000, commissionPct: [0.25, 0.3], sharePct: 0.1 };
  it("has one row per stage of the road, a math line, and no act on an empty ladder", () => {
    const f = shapeFunnel(buildLadder(input));
    expect(f.rows.map((r) => r.stage)).toEqual(["people", "picked", "free", "time", "booked", "viewed", "moved"]);
    expect(f.rows[0]).toMatchObject({ count7: 0, count30: 0, conv: null });
    expect(f.math).toContain("booked/week");
    expect(f.act).toBeNull();
  });
});
