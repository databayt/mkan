/**
 * The one ladder (2026-12-09, #130): a tenant x a home, once per stage — the unit that ends the three
 * different "broker yes" rates.
 */
import { describe, expect, it } from "vitest";
import { ACT_TEXT, buildLadder, freeUntilFrom, ladderLines, namedTime, stat, worstStage, type LadderInput } from "@/lib/monetize/ladder-pure";
import { deployState, parseBuildSha, parseCompare } from "@/lib/monetize/deploy-pure";

const NOW = Date.parse("2026-12-09T12:00:00Z");
const ago = (days: number, hours = 0) => new Date(NOW - days * 86_400_000 - hours * 3_600_000);

const base = (over: Partial<LadderInput> = {}): LadderInput => ({
  now: NOW,
  tasks: [],
  calls: [],
  requests: [],
  slots: [],
  visits: [],
  deals: [],
  typicalRentRwf: 600_000,
  commissionPct: [0.25, 0.3],
  sharePct: 0.1,
  ...over,
});
const task = (id: string, person = id, firstDaysAgo = 2, lastDaysAgo = 1) => ({ taskId: id, personKey: person, firstAt: ago(firstDaysAgo), lastAt: ago(lastDaysAgo) });
const req = (taskId: string, listingId: number, status = "PENDING", respondedHoursAfterPick: number | null = null) => ({
  taskId,
  listingId,
  consentAt: ago(1, 20),
  status,
  respondedAt: respondedHoursAfterPick == null ? null : new Date(ago(1, 20).getTime() + respondedHoursAfterPick * 3_600_000),
});

describe("the unit: one tenant x one home", () => {
  it("counts a home once however many brokers were asked or answered", () => {
    const l = buildLadder(base({
      tasks: [task("a")],
      requests: [req("a", 7, "AVAILABLE", 2), req("a", 7, "AVAILABLE", 5), req("a", 7, "RENTED", 1)],
    }));
    expect(stat(l.w7, "picked").n).toBe(1);
    expect(stat(l.w7, "free").n).toBe(1);
    // the earlier of the two answers is the wait
    expect(stat(l.w7, "free").medianWaitMs).toBe(2 * 3_600_000);
  });

  it("two homes of one tenant are two keys, one person", () => {
    const l = buildLadder(base({ tasks: [task("a")], requests: [req("a", 7), req("a", 8)] }));
    expect(stat(l.w7, "picked").n).toBe(2);
    expect(stat(l.w7, "picked").persons).toBe(1);
    expect(stat(l.w7, "people").n).toBe(1);
    expect(stat(l.w7, "picked").conv).toBe(1);
  });

  it("drops anything that is not a real person's chat", () => {
    const l = buildLadder(base({ tasks: [task("a")], requests: [req("team", 7, "AVAILABLE", 1)] }));
    expect(stat(l.w7, "picked").n).toBe(0);
  });

  it("a later stage implies the earlier ones, so conversions never pass 100% after picked", () => {
    const l = buildLadder(base({
      tasks: [task("a")],
      deals: [{ taskId: "a", listingId: 9, status: "SIGNED", createdAt: ago(1), signedAt: ago(0, 5), updatedAt: ago(0, 5), visit: { occurredAt: ago(0, 8), scheduledFor: ago(0, 8) } }],
    }));
    for (const s of ["picked", "free", "time", "booked", "viewed", "moved"] as const) expect(stat(l.w7, s).n).toBe(1);
    expect(stat(l.w7, "moved").conv).toBe(1);
  });
});

describe("the time named", () => {
  it("is a viewing_proposed with an `at` or the book_viewing tool, not an offer of slots", () => {
    expect(namedTime({ tool: "offer_viewing_slots", slots: ["Wed"], listingId: 7 })).toBeNull();
    expect(namedTime({ tool: "book_viewing", listingId: 7 })).toEqual({ listingId: 7 });
    expect(namedTime({ at: "2026-12-10T10:00:00Z", listingId: 7 })).toEqual({ listingId: 7 });
    expect(namedTime({ at: "2026-12-10T10:00:00Z" })).toBeNull();
  });
  it("is counted once per tenant and home", () => {
    const slot = (listingId: number) => ({ taskId: "a", payload: { tool: "book_viewing", at: "x", listingId }, createdAt: ago(1) });
    const l = buildLadder(base({ tasks: [task("a")], slots: [slot(7), slot(7), slot(8)] }));
    expect(stat(l.w7, "time").n).toBe(2);
  });
});

describe("windows, calls and people", () => {
  it("reads 7 and 30 days apart, and people by a message in the window", () => {
    const l = buildLadder(base({ tasks: [task("a", "p1", 2, 1), task("b", "p2", 20, 15), task("c", "p1", 25, 24)], requests: [{ ...req("b", 5), consentAt: ago(15) }] }));
    expect(stat(l.w7, "people").n).toBe(1);
    expect(stat(l.w30, "people").n).toBe(2);
    expect(stat(l.w7, "picked").n).toBe(0);
    expect(stat(l.w30, "picked").n).toBe(1);
  });
  it("splits calls into phone (gsm) and WhatsApp, one per caller, and they are not a step of the road", () => {
    const l = buildLadder(base({ calls: [{ taskId: "a", source: "gsm", at: ago(1) }, { taskId: "a", source: "gsm", at: ago(2) }, { taskId: "b", source: null, at: ago(1) }, { taskId: "c", source: "whatsapp", at: ago(40) }] }));
    expect(l.w7.calls).toEqual({ gsm: 1, whatsapp: 1 });
    expect(stat(l.w7, "calls").conv).toBeNull();
    expect(l.w30.calls.whatsapp).toBe(1);
  });
});

describe("the worst stage and its action", () => {
  // The prod week of 2026-12-09: 41 people, picked, free, a time named by 9, none booked.
  function prodWeek() {
    const tasks = Array.from({ length: 41 }, (_, i) => task(`t${i}`));
    const requests = Array.from({ length: 28 }, (_, i) => req(`t${i}`, 100 + i, i < 16 ? "AVAILABLE" : "PENDING", 3));
    const slots = Array.from({ length: 9 }, (_, i) => ({ taskId: `t${i}`, payload: { tool: "book_viewing", at: "x", listingId: 100 + i }, createdAt: ago(1) }));
    return buildLadder(base({ tasks, requests, slots }));
  }
  it("names the booking when brokers said yes and a time was named but nothing was booked", () => {
    const l = prodWeek();
    expect(stat(l.w7, "free").n).toBe(16);
    expect(stat(l.w7, "time").n).toBe(9);
    expect(l.worst?.stage).toBe("booked");
    expect(ACT_TEXT.booked).toBe("Brokers said yes but nothing booked - booking rule.");
    expect(ladderLines(l).find((x) => x.action)?.action).toBe(ACT_TEXT.booked);
  });
  it("walks to the earliest tie, skips thin stages and stays quiet when all is well", () => {
    const l = buildLadder(base({ tasks: [task("a")], requests: [req("a", 1)] }));
    expect(worstStage(l.w7)).toBeNull(); // 1 key before every stage: not judged
    const fine = buildLadder(base({ tasks: Array.from({ length: 4 }, (_, i) => task(`t${i}`)), requests: Array.from({ length: 4 }, (_, i) => req(`t${i}`, i + 1, "AVAILABLE", 1)) }));
    expect(fine.worst?.stage).toBe("time"); // free is 100%, the time named is 0
  });
  it("says each stage's action in its own words", () => {
    expect(ACT_TEXT.free).toMatch(/Brokers silent/);
    expect(ACT_TEXT.picked).toMatch(/stock or price/);
  });
});

describe("the math", () => {
  it("multiplies people a week by the conversions and finds the lever", () => {
    // 30 days: 40 people, 20 pick one home each (50%), half of those free, half of those name a time, half of those book.
    const tasks = Array.from({ length: 40 }, (_, i) => task(`t${i}`, `p${i}`, 3, 1));
    const picks = Array.from({ length: 20 }, (_, i) => req(`t${i}`, i + 1, i < 10 ? "AVAILABLE" : "PENDING", 1));
    const slots = Array.from({ length: 5 }, (_, i) => ({ taskId: `t${i}`, payload: { at: "x", listingId: i + 1 }, createdAt: ago(1) }));
    const visits = [{ taskId: "t0", listingId: 1, createdAt: ago(1) }, { taskId: "t1", listingId: 2, createdAt: ago(1) }];
    const m = buildLadder(base({ tasks, requests: picks, slots, visits })).math;
    expect(m.peoplePerWeek).toBe(40);
    expect(m.convs).toEqual({ picked: 0.5, free: 0.5, time: 0.5, booked: 0.4 });
    expect(m.expectedBookedPerWeek).toBeCloseTo(40 * 0.5 * 0.5 * 0.5 * 0.4, 6);
    // +10 points helps the stage with the smallest base most (the product is symmetric in what it multiplies).
    expect(m.bestLever?.stage).toBe("booked");
    expect(m.bestLever!.gainPerWeek).toBeCloseTo(40 * 0.5 * 0.5 * 0.5 * 0.1, 6);
  });
  it("lifts a stage at zero with +10 points, and finds nothing to gain when two stages are zero", () => {
    const tasks = Array.from({ length: 41 }, (_, i) => task(`t${i}`));
    const requests = Array.from({ length: 28 }, (_, i) => req(`t${i}`, 100 + i, i < 16 ? "AVAILABLE" : "PENDING", 3));
    const slots = Array.from({ length: 9 }, (_, i) => ({ taskId: `t${i}`, payload: { at: "x", listingId: 100 + i }, createdAt: ago(1) }));
    const m = buildLadder(base({ tasks, requests, slots })).math;
    expect(m.expectedBookedPerWeek).toBe(0);
    expect(m.bestLever?.stage).toBe("booked");
    expect(buildLadder(base({ tasks })).math.bestLever).toBeNull();
  });
  it("tracks the free threshold and projects revenue after it from the path's share", () => {
    const tasks = Array.from({ length: 12 }, (_, i) => task(`t${i}`, `p${i}`, 5, 1));
    const deals = tasks.map((t, i) => ({ taskId: t.taskId, listingId: i + 1, status: i < 6 ? "SIGNED" : "VIEWED", createdAt: ago(5), signedAt: ago(1), updatedAt: ago(1), visit: { occurredAt: ago(2), scheduledFor: ago(2) } }));
    const m = buildLadder(base({ tasks, deals, freeUntil: 24 })).math;
    expect(m.free).toEqual({ booked30: 12, threshold: 24, progress: 0.5, reached: false });
    expect(m.revenue.viewedToMoved).toBe(0.5);
    // 600K rent x 27.5% commission x 10% share, rounded to the hundred (path.ts)
    expect(m.revenue.sharePerDealRwf).toBe(16_500);
    expect(m.revenue.monthlyRwf).toBe(Math.round(((12 * 7) / 30) * (52 / 12) * 0.5 * 16_500));
  });
  it("reads MKAN_FREE_UNTIL_VIEWINGS, defaulting to 20", () => {
    expect(freeUntilFrom(undefined)).toBe(20);
    expect(freeUntilFrom("")).toBe(20);
    expect(freeUntilFrom("abc")).toBe(20);
    expect(freeUntilFrom("35")).toBe(35);
  });
});

describe("the lines for a phone", () => {
  it("says viewings booked, moved in and the free threshold, never 'Paid deals'", () => {
    const text = ladderLines(buildLadder(base({ tasks: [task("a")] }))).map((l) => l.text);
    expect(text).toContain("Viewings booked 0 · moved in 0 · free until 20 (0/20)");
    expect(text.join("\n")).not.toContain("Paid deals");
    expect(ladderLines(null)[0]!.text).toBe("The ladder is not ready");
  });
});

describe("prod behind main", () => {
  it("reads the build stamp, with or without -dirty, and nothing else", () => {
    expect(parseBuildSha("579e485")).toEqual({ sha: "579e485", dirty: false });
    expect(parseBuildSha("579e485-dirty")).toEqual({ sha: "579e485", dirty: true });
    expect(parseBuildSha(undefined)).toBeNull();
    expect(parseBuildSha("dev")).toBeNull();
  });
  it("reads GitHub's compare answer: ahead_by is how far prod is behind", () => {
    expect(parseCompare({ ahead_by: 3, base_commit: { commit: { committer: { date: "2026-12-08T10:00:00Z" } } } })).toEqual({ behindBy: 3, deployedAt: "2026-12-08T10:00:00Z" });
    expect(parseCompare({ message: "Not Found" })).toBeNull();
    expect(deployState(parseBuildSha("579e485-dirty"), null)).toEqual({ sha: "579e485", dirty: true, behindBy: null, deployedAt: null });
  });
});
