import { describe, expect, it } from "vitest";

import { bottleneck } from "@/lib/monetize/bottleneck";
import { countBriefEvents, readBriefCounts } from "@/lib/monetize/brief-source";
import { money } from "@/lib/monetize/money";
import { nextSteps } from "@/lib/monetize/next-steps";
import { buildSamples, type ScoreRaw } from "@/lib/monetize/score-samples";
import { LIVE_SINCE, scorecard } from "@/lib/monetize/scorecard";
import { scoreLevers, stepPrompt } from "@/lib/monetize/sprint-auto";
import type { BlockView } from "@/lib/monetize/types";

const NOW = Date.parse("2026-11-29T12:00:00Z");
const raw = (over: Partial<ScoreRaw> = {}): ScoreRaw => ({
  now: NOW,
  post: [],
  post30: null,
  people30: 40,
  returning30: 0,
  tiktokPeople30: 0,
  asks: { sent: 100, answered: 10, tasks: 20, yes: 2 },
  picks: { shown: 0, picked: 0 },
  told: { asked: 0, told3h: 0, answers: 0, told1h: 0 },
  deals: { booked: 0, viewed: 0, paid: 0 },
  brokers: { asked: 0, optOut: 0, saidYes: 0, agreed: 0, replyMedianMin: null, replyN: 0 },
  feedback: { tenantAvg: null, tenantN: 0, brokerAvg: null, brokerN: 0, up: 0, down: 0 },
  messagesToAsk: { median: null, n: 0 },
  stops: 0,
  waTenants: 0,
  week: { people: null, shortlisted: null, tasks: 0, failed: 0, p50: null, turns: 0, messages: null, handoffs: null, evalReader: null },
  ...over,
});

const part = (view: ReturnType<typeof scorecard>, key: string) => view.tiles.flatMap((t) => t.parts).find((p) => p.key === key)!;

describe("brief-source", () => {
  const sent = (briefId: string, brokerId: string) => ({ kind: "broker_contact_started", payload: { brief: true, briefId, brokerId } });
  const offer = (briefId: string, brokerId: string) => ({ kind: "broker_replied", payload: { brief: true, briefId, brokerId, offered: true } });
  it("counts briefs through the agent's own counter, offers never above sent", () => {
    expect(countBriefEvents([sent("t1", "b1"), sent("t1", "b2"), sent("t1", "b1"), offer("t1", "b1"), { kind: "broker_replied", payload: { briefId: "x" } }])).toEqual({ briefsSent: 2, briefsWithOffer: 1 });
    expect(countBriefEvents([offer("t1", "b1"), offer("t2", "b1")])).toEqual({ briefsSent: 0, briefsWithOffer: 0 });
  });
  it("reads null when the source fails", async () => {
    expect(await readBriefCounts({ events: async () => [sent("t", "b")] }, new Date())).toEqual({ briefsSent: 1, briefsWithOffer: 0 });
    expect(await readBriefCounts({ events: async () => { throw new Error("x"); } }, new Date())).toBeNull();
  });
});

describe("freshAsked and briefToOffer", () => {
  it("are thin until their sample, never 0%", () => {
    const v = scorecard(buildSamples(raw()).samples);
    expect(part(v, "freshAsked").status).toBe("thin");
    expect(part(v, "briefToOffer").status).toBe("thin");
    const few = scorecard(buildSamples(raw({ fresh: { asked: 4, fresh: 0 }, brief: { briefsSent: 4, briefsWithOffer: 0 } })).samples);
    expect(part(few, "freshAsked").status).toBe("thin");
  });

  it("are judged against 70% and 30% from 5 samples, and sit in the brokers tile outside the funnel", () => {
    const v = scorecard(buildSamples(raw({ fresh: { asked: 10, fresh: 3 }, brief: { briefsSent: 10, briefsWithOffer: 4 } })).samples);
    expect(part(v, "freshAsked")).toMatchObject({ tile: "brokers", status: "missed", value: 0.3 });
    expect(part(v, "briefToOffer")).toMatchObject({ tile: "brokers", status: "met" });
    expect(v.funnel.steps.map((s) => s.key)).not.toContain("freshAsked");
  });
});

describe("since the driver", () => {
  it("is Nov 22 and reads the road from asked to paid with the rate from the step before", () => {
    expect(new Date(LIVE_SINCE).toISOString().slice(0, 10)).toBe("2026-11-22");
    const { samples, counts, followers, live } = buildSamples(raw({ live: { asked: 12, yes: 0, viewing: 0, viewed: 0, paid: 0 } }));
    const v = scorecard(samples, counts, followers, live);
    expect(v.funnel.live!.steps.map((s) => [s.key, s.count, s.rate])).toEqual([["asked", 12, null], ["yes", 0, 0], ["viewing", 0, null], ["viewed", 0, null], ["paid", 0, null]]);
    expect(scorecard(samples, counts).funnel.live).toBeNull();
  });
});

describe("levers", () => {
  const blocks = [] as BlockView[];
  const m = money({ received: {}, dealEarnedRwf: 0, apiUsd: 0, tiktokUsd: 0, fixedRwf: 27000, chats: 0, leads: 0, paidDeals: 0, monthElapsed: 0.1 });
  const base = { money: m, blocks, bottleneck: bottleneck([]), gates: { brokerSends: "gated", capped: false }, fixedEstimated: false, shortlisted: 3, paidDealsMonth: 1 };

  it("raise a to-do when below target and fall off when met or unmeasured", () => {
    const low = scorecard(buildSamples(raw({ fresh: { asked: 10, fresh: 2 } })).samples);
    const keys = nextSteps({ ...base, score: low }).map((s) => s.key);
    expect(keys).toEqual(expect.arrayContaining(["freshAsked", "askedToYes"]));
    const ok = scorecard(buildSamples(raw({ fresh: { asked: 10, fresh: 9 }, asks: { sent: 100, answered: 50, tasks: 20, yes: 10 } })).samples);
    expect(nextSteps({ ...base, score: ok }).map((s) => s.key)).not.toEqual(expect.arrayContaining(["freshAsked"]));
    expect(nextSteps({ ...base, score: scorecard({}) }).map((s) => s.key)).toEqual(["breakEven"]);
    expect(nextSteps(base).map((s) => s.key)).toEqual(["breakEven"]);
  });

  it("have a prompt with why, do and done-when, and reach the planner context", () => {
    const low = scorecard(buildSamples(raw({ fresh: { asked: 10, fresh: 2 }, live: { asked: 12, yes: 0, viewing: 0, viewed: 0, paid: 0 } })).samples, {}, null, { asked: 12, yes: 0, viewing: 0, viewed: 0, paid: 0 });
    for (const s of nextSteps({ ...base, score: low }).filter((x) => x.key === "freshAsked" || x.key === "askedToYes")) {
      const p = stepPrompt(s)!;
      expect(p.text).toMatch(/Done when/);
      expect(p.text).toMatch(/fresh|brief/i);
    }
    const ctx = scoreLevers(low)!;
    expect(ctx.freshAsked).toMatchObject({ part: "freshAsked", counted: true });
    expect(ctx.sinceDriver!.since).toBe("2026-11-22");
  });
});
