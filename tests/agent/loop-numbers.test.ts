/**
 * The numbers with what each means (2026-11-15), worded over the funnel code /monetize already uses.
 */
import { describe, expect, it } from "vitest";
import type { ChannelInbound, InboundOverview, InboundUpstream } from "@/lib/monetize/inbound-pure";
import type { ChatFacts, ChatStage } from "@/lib/monetize/chat-funnel-pure";
import { buildLadder } from "@/lib/monetize/ladder-pure";
import { inboundBlock, inboundMoved, numbersLines, numbersMessage, numbersShort, type NumbersInput } from "@/components/agent/loop-numbers-pure";

const now = new Date("2026-11-22T12:00:00Z");
const hoursAfter = (base: Date, h: number) => new Date(base.getTime() + h * 3_600_000);
const day = (d: number) => new Date(now.getTime() - d * 86_400_000);

/** A chat that reached `to`, with stamps `step` hours apart. */
function chat(id: string, to: ChatStage, stepHours = 1, startedDaysAgo = 2, channel: "wa" | "web" = "wa"): ChatFacts {
  const stages: ChatStage[] = ["chat", "homes", "pick", "asked", "yes", "time", "booked", "viewed", "signed", "paid"];
  const at: ChatFacts["at"] = {};
  const t0 = day(startedDaysAgo);
  stages.slice(0, stages.indexOf(to) + 1).forEach((s, i) => (at[s] = hoursAfter(t0, i * stepHours)));
  return { id, channel, source: "organic", lang: "en", rent: 400_000, at, lastTenantAt: t0 };
}
const input = (chats: ChatFacts[], over: Partial<NumbersInput> = {}): NumbersInput => ({ now, chats, paidDeals: [], quoting: 0, ...over });
const line = (lines: ReturnType<typeof numbersLines>, key: string) => lines.find((l) => l.key === key)!;

const ago = (days: number, hours = 0) => new Date(now.getTime() - days * 86_400_000 - hours * 3_600_000);
/** The prod week of 2026-12-09: 41 people, 28 picked, 16 free, 9 named a time, none booked. */
function prodLadder() {
  const tasks = Array.from({ length: 41 }, (_, i) => ({ taskId: `t${i}`, personKey: `t${i}`, firstAt: ago(2), lastAt: ago(1) }));
  const requests = Array.from({ length: 28 }, (_, i) => ({ taskId: `t${i}`, listingId: 100 + i, consentAt: ago(1, 20), status: i < 16 ? "AVAILABLE" : "PENDING", respondedAt: i < 16 ? ago(1, 17) : null }));
  const slots = Array.from({ length: 9 }, (_, i) => ({ taskId: `t${i}`, payload: { tool: "book_viewing", at: "x", listingId: 100 + i }, createdAt: ago(1) }));
  return buildLadder({ now: now.getTime(), tasks, calls: [], requests, slots, visits: [], deals: [], typicalRentRwf: 600_000, commissionPct: [0.25, 0.3], sharePct: 0.1 });
}

describe("the numbers", () => {
  it("opens with the ladder: people, picked, broker free, time named, booked", () => {
    const lines = numbersLines(input([], { ladder: prodLadder() }));
    expect(line(lines, "tenants").text).toBe("Real people this week: 41");
    expect(line(lines, "ladder-picked").text).toMatch(/^Picked a home: 28 of 41 people \(68%\)/);
    expect(line(lines, "ladder-free").text).toMatch(/^Broker said free: 16 of 28 \(57%\)/);
    expect(line(lines, "ladder-time").text).toMatch(/^Time named: 9 of 16 \(56%\)/);
    expect(line(lines, "ladder-booked").text).toMatch(/^Viewing booked: 0 of 9 \(0%\)/);
  });

  it("derives the act from the worst stage, not from a fixed sentence", () => {
    const lines = numbersLines(input([], { ladder: prodLadder() }));
    expect(line(lines, "ladder-booked").action).toBe("Brokers said yes but nothing booked - booking rule.");
    expect(line(lines, "ladder-free").action).toBeNull();
    const short = numbersShort(lines);
    expect(short).toContain("act: Brokers said yes but nothing booked - booking rule.");
    expect(short).not.toContain("Call the tenant");
  });

  it("says brokers are silent when the broker-free stage is the worst", () => {
    const tasks = Array.from({ length: 6 }, (_, i) => ({ taskId: `t${i}`, personKey: `t${i}`, firstAt: ago(2), lastAt: ago(1) }));
    const requests = Array.from({ length: 6 }, (_, i) => ({ taskId: `t${i}`, listingId: i + 1, consentAt: ago(1, 20), status: i < 1 ? "AVAILABLE" : "PENDING", respondedAt: i < 1 ? ago(1, 17) : null }));
    const l = buildLadder({ now: now.getTime(), tasks, calls: [], requests, slots: [], visits: [], deals: [], typicalRentRwf: null, commissionPct: [0.25, 0.3], sharePct: 0.1 });
    expect(line(numbersLines(input([], { ladder: l })), "ladder-free").action).toBe("Brokers silent - the line asks the next broker.");
  });

  it("replaces 'Paid deals 0/10' with viewings booked, moved in and the free threshold", () => {
    const lines = numbersLines(input([], { ladder: prodLadder() }));
    expect(line(lines, "free-goal").text).toBe("Viewings booked 0 · moved in 0 · free until 20 (0/20)");
    expect(lines.find((l) => l.key === "paid-goal")).toBeUndefined();
  });

  it("says the ladder is not ready rather than printing zeros that look real", () => {
    expect(numbersLines(input([], { ladder: null }))[0]!.text).toBe("The ladder is not ready");
  });

  it("nets the share against the trip and leans to bigger homes when it is negative", () => {
    const none = numbersLines(input([]));
    expect(line(none, "net").text).toBe("Net per deal: no paid deal yet");
    const win = numbersLines(input([], { paidDeals: [{ mkanShare: 35_000, tripCost: 5_000, paidAt: day(1) }] }));
    expect(line(win, "net").text).toBe("Net per deal: RWF 30,000 over 1 paid deal");
    expect(line(win, "net").action).toBeNull();
    const loss = numbersLines(input([], { paidDeals: [{ mkanShare: 9_000, tripCost: 12_000, paidAt: day(1) }] }));
    expect(line(loss, "net").text).toContain("-3,000");
    expect(line(loss, "net").action).toMatch(/700,000/);
  });

  it("tracks the pivot gate: 20 real tenants and a viewing by 29 Nov", () => {
    const few = numbersLines({ ...input([chat("a", "chat")]), now: new Date("2026-11-24T12:00:00Z") });
    expect(line(few, "pivot").text).toBe("Pivot gate: 1/20 tenants, 0 viewings (by 2026-11-29)");
    expect(line(few, "pivot").action).toMatch(/week left/);
    const met = numbersLines(input([chat("v", "booked"), ...Array.from({ length: 19 }, (_, i) => chat(`c${i}`, "chat"))]));
    expect(line(met, "pivot").meaning).toBe("The gate is met.");
    expect(line(met, "pivot").action).toBeNull();
    const late = numbersLines({ ...input([chat("a", "chat")]), now: new Date("2026-12-01T12:00:00Z") });
    expect(line(late, "pivot").action).toMatch(/^Pivot/);
  });

  it("counts chats quoting a K-code", () => {
    expect(line(numbersLines(input([], { quoting: 3 })), "quoting").text).toBe("Chats quoting a K-code: 3");
  });
});

describe("the words", () => {
  it("prints each line with its meaning and action", () => {
    const lines = numbersLines(input([], { ladder: prodLadder() }));
    const text = numbersMessage(lines);
    expect(text.startsWith("Numbers — the last 7 days\n• Real people this week: 41")).toBe(true);
    expect(text).toContain("  → Brokers said yes but nothing booked - booking rule.");
  });
  it("sums up in one line for an empty day", () => {
    const short = numbersShort(numbersLines(input([], { ladder: prodLadder() })));
    expect(short).toContain("Real people this week: 41");
    expect(short).toContain("Viewings booked 0 · moved in 0 · free until 20 (0/20)");
  });
});

// ── Inbound (2026-11-16) ──
const up = (reach: number, intent = 0, tiktokViews: number | null = null): InboundUpstream => ({ reach, intent, tiktokViews });
function chan(channel: "web" | "wa", week: number, lastWeek: number, w: InboundUpstream, l: InboundUpstream, sources: { source: string; n: number }[] = [], movedToWa = 0): ChannelInbound {
  return { channel, today: 0, week, lastWeek, days30: week, series: [], sources, movedToWa, upstream: { week: w, lastWeek: l } };
}
function overview(over: { web?: Partial<ChannelInbound>; wa?: Partial<ChannelInbound> } = {}): InboundOverview {
  const web = { ...chan("web", 3, 2, up(100, 20), up(100, 20), [{ source: "fb-mkan1", n: 2 }, { source: "organic", n: 1 }], 1), ...over.web };
  const wa = { ...chan("wa", 2, 1, up(10, 10, 5000), up(10, 10, 5000), [{ source: "tiktok", n: 2 }]), ...over.wa };
  return { generatedAt: "2026-11-22T10:00:00Z", day: "2026-11-22", web, wa, total: { today: 0, week: web.week + wa.week, lastWeek: web.lastWeek + wa.lastWeek, target: 7 }, people: [], bottleneck: { now: "pick", next: "asked", nextRate: 0.32 } };
}

describe("the inbound block", () => {
  it("opens the Sunday message with the numbers, the sources and the bottleneck", () => {
    const text = numbersMessage(numbersLines(input([])), undefined, overview());
    expect(text.startsWith("People reaching us this week: 5 of 7 (last week 3)\n")).toBe(true);
    expect(text).toContain("Web: 3 (last week 2) · → WhatsApp 1");
    expect(text).toContain("WhatsApp: 2 (last week 1)");
    expect(text).toContain("Bottleneck: pick · next: asked 32%");
    expect(text).toContain("Sources this week:\n• Web: fb-mkan1 2, organic 1\n• WhatsApp: tiktok 2");
    // the existing lines stay, after it
    expect(text.indexOf("Numbers — the last 7 days")).toBeGreaterThan(text.indexOf("Bottleneck"));
    expect(text).toContain("The ladder is not ready");
  });
  it("says so when the numbers are not ready, and leaves the old message alone when asked for none", () => {
    expect(numbersMessage([], undefined, null)).toContain("inbound numbers not ready");
    expect(inboundBlock(null)).toEqual(["Inbound: inbound numbers not ready."]);
    expect(numbersMessage([])).toBe("Numbers — the last 7 days");
  });
  it("names counting's start when every upstream number is zero", () => {
    const z = overview({ web: { upstream: { week: up(0), lastWeek: up(0) } }, wa: { upstream: { week: up(0, 0, null), lastWeek: up(0, 0, null) } } });
    expect(inboundMoved(z)).toEqual(["Upstream counting started 16 Nov: nothing to compare yet."]);
  });
  it("reach fell: the problem is reach, not the chat", () => {
    const m = inboundMoved(overview({ web: { upstream: { week: up(60, 12), lastWeek: up(100, 20) } } }));
    expect(m[0]).toBe("Web visitors fell 40% → fewer people saw us: the problem is reach, not the chat.");
  });
  it("reach held but intent fell: the call to action", () => {
    const m = inboundMoved(overview({ web: { upstream: { week: up(100, 10), lastWeek: up(100, 20) } } }));
    expect(m[0]).toContain("people came but didn't open the chat: the pages' call to action");
  });
  it("taps held but WhatsApp arrivals fell: the WhatsApp door", () => {
    const m = inboundMoved(overview({ wa: { week: 1, lastWeek: 4 } }));
    expect(m[1]).toContain("people tapped but didn't write: the WhatsApp door");
  });
  it("all held but web people fell: the first screen", () => {
    const m = inboundMoved(overview({ web: { week: 1, lastWeek: 4 } }));
    expect(m[0]).toContain("they opened the chat but didn't write: the first screen");
  });
  it("TikTok views and taps falling both read as reach on WhatsApp", () => {
    expect(inboundMoved(overview({ wa: { upstream: { week: up(10, 10, 2000), lastWeek: up(10, 10, 5000) } } }))[1]).toBe("TikTok views fell 60% → fewer people saw us: the problem is reach, not the chat.");
    expect(inboundMoved(overview({ wa: { upstream: { week: up(5, 5, 5000), lastWeek: up(10, 10, 5000) } } }))[1]).toContain("WhatsApp taps fell 50%");
  });
  it("a fall under 30% is not named", () => {
    expect(inboundMoved(overview({ web: { upstream: { week: up(80, 20), lastWeek: up(100, 20) } } }))[0]).toBe("Web: nothing fell by 30% or more.");
  });
  it("shows no sources as none, and reads a percent rate as it is", () => {
    const o = overview({ web: { sources: [] } });
    o.bottleneck = { now: "first_reply", next: null, nextRate: null };
    const text = inboundBlock(o).join("\n");
    expect(text).toContain("• Web: none");
    expect(text).toContain("Bottleneck: first reply");
  });
});
