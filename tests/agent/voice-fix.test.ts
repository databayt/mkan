// @vitest-environment node
/** Track E fix round (2026-12-09): the budget is asked once and plainly, what they asked for comes first, small talk and sellers get a line. */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("server-only", () => ({}));

import { budgetAsksIn, guardDriverText, matchFirst, matchesStated, withoutBudgetQuestion, type GuardContext } from "@/components/agent/driver-pure";
import { findTells, repeatsQuestion } from "@/components/agent/tells-pure";
import { clarifyTurn } from "@/components/agent/clarify-pure";
import { helloText, notATenant, notTenantText, smallTalkText } from "@/components/agent/whatsapp-format";
import { EMPTY_REQUIREMENTS } from "@/components/agent/requirements";

const ctx = (over: Partial<GuardContext> = {}): GuardContext => ({ allowed: new Set(["200000", "200", "1", "2", "150", "400"]), tenantText: "hi", anyConfirmed: false, budgetKnown: false, said: [], firstTurn: false, ...over });

describe("the budget is asked at most once, plainly", () => {
  it("never the three-figure menu", () => {
    for (const lang of ["en", "fr", "rw", "sw", "ar"] as const) {
      const t = clarifyTurn(EMPTY_REQUIREMENTS, null, lang)!;
      expect(t.field).toBe("budget");
      expect(t.text).not.toMatch(/150K|330K|500K/);
      expect(t.options).toEqual([]);
    }
    expect(clarifyTurn(EMPTY_REQUIREMENTS, null, "en")!.text).toBe("What's your budget roughly each month?");
  });
  it("counts the budget questions already in the chat, the old menu and the Phase 1 mark included", () => {
    expect(budgetAsksIn(["Hello! What's your budget roughly each month?", "(asked for their budget)", "Got it. Is it closer to 150k, 330k or 500k a month?", "Here is one in Remera."])).toBe(3);
    expect(budgetAsksIn(["Here is one, 130k a month. Too much?"])).toBe(0);
    expect(budgetAsksIn(["Happy to help. Tell me the area, the size and your budget, and I'll find homes."])).toBe(1);
  });
  it("a second budget question is cut out when a plain line is left, refused when not", () => {
    const g = guardDriverText("A 1-bed, got it. What's the most you can pay a month?", ctx({ budgetAsked: 1 }));
    expect(g).toMatchObject({ ok: true });
    expect(g.ok && g.text).not.toMatch(/\?/);
    const g2 = guardDriverText("What's the most you can pay a month?", ctx({ budgetAsked: 1 }));
    expect(g2.ok).toBe(false);
    expect(!g2.ok && g2.reason).toMatch(/do not ask it again/);
    expect(guardDriverText("What's your budget roughly each month?", ctx({ budgetAsked: 0 })).ok).toBe(true);
  });
  it("the price asks instead: 'this one is 200k a month, too much?' is allowed", () => {
    expect(guardDriverText("This one is a furnished 2-bed, 200k a month. Too much?", ctx({ budgetAsked: 1 })).ok).toBe(true);
  });
  it("withoutBudgetQuestion leaves other sentences alone", () => {
    expect(withoutBudgetQuestion("Fine, no worries. What's your budget?")).toBe("Fine, no worries.");
    expect(withoutBudgetQuestion("Just this one.")).toBe("Just this one.");
  });
});

describe("the same question is never sent twice in a chat", () => {
  const earlier = ["Which area do you like, Kicukiro or Remera?"];
  it("flags a question asked again, word for word or nearly", () => {
    expect(repeatsQuestion("Which area do you like, Kicukiro or Remera?", earlier)).toBe(true);
    expect(repeatsQuestion("And which area do you like, Kicukiro or Remera?", earlier)).toBe(true);
    expect(repeatsQuestion("Do you want to see it on Thursday?", earlier)).toBe(false);
    expect(findTells("Which area do you like, Kicukiro or Remera?", { earlier })).toContain("repeat-question");
  });
  it("the guard refuses it with a reason that moves the chat on", () => {
    const g = guardDriverText("Which area do you like, Kicukiro or Remera?", ctx({ said: earlier }));
    expect(g.ok).toBe(false);
    expect(!g.ok && g.reason).toMatch(/already asked that question/);
  });
});

describe("what they asked for comes first", () => {
  const home = (id: number, bedrooms: number | null, over: Record<string, unknown> = {}) => ({ id, bedrooms, furnished: null, district: "GASABO", zone: null, availability: "unconfirmed", ...over });
  it("a 1-bed outranks a confirmed-free 2-bed when a 1-bed was asked", () => {
    const r = matchFirst([home(1, 2, { availability: "confirmed" }), home(2, 1), home(3, 1, { availability: "confirmed" })], { bedrooms: 1 });
    expect(r.ordered.map((h) => h.id)).toEqual([3, 2, 1]);
    expect(r.exact).toBe(true);
  });
  it("furnished means known furnished: unknown is not a match", () => {
    expect(matchesStated(home(1, 2), { bedrooms: 2, furnished: true })).toBe(false);
    expect(matchesStated(home(1, 2, { furnished: true }), { bedrooms: 2, furnished: true })).toBe(true);
  });
  it("with nothing matching it says so (exact false) and keeps the order", () => {
    const r = matchFirst([home(1, 2), home(2, 3)], { bedrooms: 1 });
    expect(r.exact).toBe(false);
    expect(r.ordered.map((h) => h.id)).toEqual([1, 2]);
  });
  it("no stated need: unchanged, confirmed first", () => {
    expect(matchFirst([home(1, 2), home(2, 1, { availability: "confirmed" })], {}).ordered.map((h) => h.id)).toEqual([2, 1]);
  });
});

describe("small talk, strangers and non-tenants get a line, never silence", () => {
  it("the first line is short, in the new voice, and steers to a home", () => {
    for (const lang of ["en", "fr", "rw", "sw", "ar"] as const) {
      expect(helloText(lang).length).toBeLessThan(140);
      expect(helloText(lang)).not.toMatch(/area, the number of bedrooms and your budget/);
      expect(findTells(helloText(lang))).toEqual([]);
      expect(smallTalkText(lang, "Babe")).toMatch(/[?؟]$/);
    }
    expect(smallTalkText("en", "How are you")).not.toBe("");
  });
  it("a seller or a landlord is recognised; a tenant is not", () => {
    expect(notATenant("We supply building materials, cement and tiles")).toBe("seller");
    expect(notATenant("2 House with it's own gate if you have your own house materials")).toBe("seller");
    expect(notATenant("I have a house for rent in Kanombe")).toBe("landlord");
    expect(notATenant("I'm a broker in Remera")).toBe("landlord");
    expect(notATenant("I'm looking for a 2 bedroom in Remera")).toBeNull();
    expect(notATenant("Hello")).toBeNull();
    expect(notTenantText("en", "landlord")).toBe("We only help people rent homes. If you have a home to rent out, send me the details.");
    expect(notTenantText("en", "seller")).not.toMatch(/budget|\?/);
  });
});
