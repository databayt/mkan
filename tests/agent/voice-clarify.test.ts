/**
 * The Claude-like voice (2026-11-30): a guess plus ONE question with options, a pinned home's brief carried over,
 * no filler, one or two lines, a greeting only on the first turn.
 */
import { describe, expect, it } from "vitest";
import { carryOverBrief, rentBandOf } from "@/components/agent/carry-pure";
import { askOptions, clarifyTurn, nextAskField } from "@/components/agent/clarify-pure";
import { FILLER_RE, greetsAfterFirstTurn, questionCount } from "@/components/agent/filler-pure";
import { buildVoicePrompt, guardNotice, MAX_LINES } from "@/components/agent/voice-pure";
import { DRIVER_SYSTEM, guardDriverText, type GuardContext } from "@/components/agent/driver-pure";
import { EMPTY_REQUIREMENTS, type Requirements } from "@/components/agent/requirements";

const req = (o: Partial<Requirements> = {}): Requirements => ({ ...EMPTY_REQUIREMENTS, stay: "long", ...o });

describe("carry the pinned home over", () => {
  it("fills area and size the tenant has not said, and keeps the rent only as an assumed band", () => {
    const { requirements, assumed } = carryOverBrief(req(), { district: "kicukiro", bedrooms: 2, rent: 300_000 });
    expect(requirements.district).toBe("KICUKIRO");
    expect(requirements.bedrooms).toBe(2);
    expect(requirements.maxPrice).toBeNull(); // never a stated budget (ref-budget-pure.ts)
    expect(assumed?.rentBand).toEqual([260_000, 350_000]);
  });
  it("never overrides what the tenant said", () => {
    const { requirements, assumed } = carryOverBrief(req({ district: "GASABO", bedrooms: 3, maxPrice: 200_000 }), { district: "KICUKIRO", bedrooms: 2, rent: 300_000 });
    expect(requirements.district).toBe("GASABO");
    expect(requirements.bedrooms).toBe(3);
    expect(assumed).toBeNull();
  });
  it("is a no-op with no pinned home, and a rent alone makes a band", () => {
    expect(carryOverBrief(req(), null).assumed).toBeNull();
    expect(rentBandOf(0)).toBeNull();
    expect(carryOverBrief(req(), { rent: 100_000 }).assumed?.rentBand).toEqual([90_000, 120_000]);
  });
});

describe("one guess and ONE question", () => {
  it("asks the budget first, then the area, then the size, then the type", () => {
    expect(nextAskField(req())).toBe("budget");
    expect(nextAskField(req({ maxPrice: 300_000 }))).toBe("area");
    expect(nextAskField(req({ maxPrice: 300_000, district: "GASABO" }))).toBe("size");
    expect(nextAskField(req({ maxPrice: 300_000, district: "GASABO", bedrooms: 2 }))).toBe("type");
    expect(nextAskField(req({ maxPrice: 300_000, district: "GASABO", bedrooms: 2, homeType: "apartment" }))).toBeNull();
  });
  it("words the guess from a pinned home, with 2-3 options and one question mark", () => {
    const { requirements, assumed } = carryOverBrief(req(), { district: "KICUKIRO", bedrooms: 2, rent: 300_000 });
    const t = clarifyTurn(requirements, assumed, "en")!;
    expect(t.field).toBe("budget");
    expect(t.text).toBe("Sounds like a 2-bed in Kicukiro — 260K, 310K or 350K a month?");
    expect(questionCount(t.text)).toBe(1);
    expect(t.options.length).toBeGreaterThanOrEqual(2);
    expect(t.options.length).toBeLessThanOrEqual(3);
  });
  it("leads the area options with the pinned district, and guesses the rent when asking about something else", () => {
    expect(askOptions("area", req(), { from: "pinned-home", district: "KICUKIRO" }, "en")[0]).toBe("Kicukiro");
    const t = clarifyTurn(req({ maxPrice: 300_000 }), { from: "pinned-home", bedrooms: 2, rentBand: [260_000, 350_000] }, "en")!;
    expect(t.field).toBe("area");
    expect(t.text).toContain("a 2-bed");
    expect(t.text).toContain("around 310K");
    expect(t.text.endsWith("Gasabo, Kicukiro or Nyarugenge?")).toBe(true);
  });
  it("asks plainly when nothing is known, in the person's language", () => {
    expect(clarifyTurn(req(), null, "en")!.text).toBe("150K, 330K or 500K a month?");
    const ar = clarifyTurn(req({ maxPrice: 300_000 }), null, "ar")!;
    expect(ar.text).toMatch(/[؀-ۿ]/);
    expect(ar.text.endsWith("؟")).toBe(true);
    expect(clarifyTurn(req({ maxPrice: 1, district: "GASABO", bedrooms: 1, homeType: "room" }), null, "en")).toBeNull();
  });
});

describe("no filler, one or two lines, a greeting only first", () => {
  it.each(["Great question!", "I'd be happy to help", "Feel free to ask", "Don't hesitate to write", "Certainly! Here you go", "N'hésitez pas à écrire", "Avec plaisir!", "Excellente question"])("bans %s", (s) => {
    expect(FILLER_RE.test(s)).toBe(true);
  });
  it("lets plain warm lines through", () => {
    expect(FILLER_RE.test("We are checking it with the broker; usually within a day.")).toBe(false);
  });

  const facts = { home: "2-bedroom in Kimironko", ref: "K6523" };
  const ctx = { lang: "en" as const, sent: [] as string[] };
  it("caps a notice at two lines and refuses filler", () => {
    expect(MAX_LINES).toBe(2);
    expect(guardNotice("Line one here.\nLine two here.\nLine three here.", facts, ctx)).toEqual({ ok: false, reason: "more than two lines" });
    expect(guardNotice("Great question! We are on it with the broker.", facts, ctx)).toEqual({ ok: false, reason: "filler wording" });
    expect(guardNotice("Still no word from the broker on K6523; I will tell you when I hear.", facts, ctx).ok).toBe(true);
  });
  it("tells the notice model the 220 target and to skip the opener after the first message", () => {
    const first = buildVoicePrompt("followUp", facts, ctx, "plain").system;
    const later = buildVoicePrompt("followUp", facts, { ...ctx, sent: ["Hello, welcome to Mkan."] }, "plain").system;
    expect(first).toContain("about 220 characters");
    expect(first).toContain("one warm greeting");
    expect(later).toContain("no greeting and no opener");
    expect(later).toContain("great question");
  });

  const g = (over: Partial<GuardContext> = {}): GuardContext => ({ allowed: new Set(["1", "2", "3"]), tenantText: "ok", anyConfirmed: false, budgetKnown: false, said: [], ...over });
  it("the driver refuses filler, a late greeting and two questions", () => {
    expect(guardDriverText("Great question! We check it with the broker.", g()).ok).toBe(false);
    expect(guardDriverText("Hello again! Which area do you prefer?", g({ firstTurn: false })).ok).toBe(false);
    expect(guardDriverText("Muraho! Which area do you prefer?", g({ firstTurn: true })).ok).toBe(true);
    expect(guardDriverText("Which area? And how many bedrooms?", g()).ok).toBe(false);
    expect(guardDriverText("Sounds like a 2-bed — Kicukiro or Gasabo?", g({ firstTurn: false })).ok).toBe(true);
  });
  it("a tenant who just greeted is greeted back", () => {
    expect(greetsAfterFirstTurn("Muraho! Which area?", false, "muraho")).toBe(false);
    expect(greetsAfterFirstTurn("Muraho! Which area?", false, "120k kimironko")).toBe(true);
  });
  it("the driver prompt asks for guess + one question + options", () => {
    expect(DRIVER_SYSTEM).toContain("short GUESS");
    expect(DRIVER_SYSTEM).toContain("state.suggestedAsk");
    expect(DRIVER_SYSTEM).toContain("about 220 characters");
  });
});
