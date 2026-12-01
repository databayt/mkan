import { describe, expect, it } from "vitest";
import { FRESH_CONFIRM_MS, TAKEN_WINDOW_MS, verdictsOf, withVerdicts } from "@/components/agent/confirm-pure";
import { EMPTY_REQUIREMENTS } from "@/components/agent/requirements";
import { writerFacts } from "@/components/agent/writer";
import type { ShortlistItem } from "@/components/agent/types";

const NOW = new Date("2026-12-01T12:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const H = 3_600_000;
const D = 86_400_000;

describe("verdictsOf — what a broker's word is worth", () => {
  it("a yes from the last 48 h confirms; an older one does not", () => {
    const v = verdictsOf(
      [
        { listingId: 1, status: "AVAILABLE", respondedAt: ago(47 * H) },
        { listingId: 2, status: "AVAILABLE", respondedAt: ago(49 * H) },
      ],
      NOW,
    );
    expect([...v.fresh]).toEqual([1]);
    expect(v.taken.size).toBe(0);
  });

  it("a rented answer from the last 14 days takes the home out, whichever chat it came from", () => {
    const v = verdictsOf([{ listingId: 6972, status: "RENTED", respondedAt: ago(8 * D) }], NOW);
    expect(v.taken.has(6972)).toBe(true);
    expect(v.fresh.has(6972)).toBe(false);
  });

  it("a rented answer older than 14 days no longer holds", () => {
    const v = verdictsOf([{ listingId: 5, status: "RENTED", respondedAt: ago(TAKEN_WINDOW_MS + H) }], NOW);
    expect(v.taken.size).toBe(0);
  });

  it("never confirms a home that was called rented later (or at all after the yes)", () => {
    const v = verdictsOf(
      [
        { listingId: 9, status: "AVAILABLE", respondedAt: ago(10 * H) },
        { listingId: 9, status: "RENTED", respondedAt: ago(2 * H) },
      ],
      NOW,
    );
    expect(v.taken.has(9)).toBe(true);
    expect(v.fresh.has(9)).toBe(false);
  });

  it("a yes AFTER a rented answer lifts it (the home is free again)", () => {
    const v = verdictsOf(
      [
        { listingId: 9, status: "RENTED", respondedAt: ago(5 * D) },
        { listingId: 9, status: "AVAILABLE", respondedAt: ago(1 * H) },
      ],
      NOW,
    );
    expect(v.taken.has(9)).toBe(false);
    expect(v.fresh.has(9)).toBe(true);
  });

  it("ignores unanswered rows and other statuses", () => {
    const v = verdictsOf(
      [
        { listingId: 1, status: "AVAILABLE", respondedAt: null },
        { listingId: 2, status: "PENDING", respondedAt: ago(H) },
        { listingId: 3, status: "NO_REPLY", respondedAt: ago(H) },
      ],
      NOW,
    );
    expect(v.fresh.size + v.taken.size).toBe(0);
  });

  it("the windows are 48 h and 14 days", () => {
    expect(FRESH_CONFIRM_MS).toBe(48 * H);
    expect(TAKEN_WINDOW_MS).toBe(14 * D);
  });
});

describe("withVerdicts", () => {
  const v = verdictsOf([{ listingId: 1, status: "AVAILABLE", respondedAt: ago(H) }, { listingId: 3, status: "RENTED", respondedAt: ago(H) }], NOW);
  it("keeps a fresh confirmation, downgrades a stale one, marks a taken home rented", () => {
    expect(withVerdicts({ id: 1, availability: "confirmed" }, v).availability).toBe("confirmed");
    expect(withVerdicts({ id: 2, availability: "confirmed" }, v).availability).toBe("unconfirmed");
    expect(withVerdicts({ id: 3, availability: "confirmed" }, v).availability).toBe("rented");
    expect(withVerdicts({ id: 4, availability: "asked" }, v).availability).toBe("asked");
  });
});

describe("the writer's `confirmed` flag", () => {
  const item = { id: 7, title: "2-bedroom", district: "KICUKIRO", bedrooms: 2, bathrooms: 1, cost: { headline: 450_000, period: "month", lines: [] }, reasons: [], availability: "confirmed" } as unknown as ShortlistItem;
  const facts = (confirmedIds?: ReadonlySet<number>) =>
    writerFacts({ lang: "en", requirements: { ...EMPTY_REQUIREMENTS, stay: "long" }, relaxed: [], shortlist: [item], confirmedIds }).homes[0]!.confirmed;
  it("is true only with an AVAILABLE answer from the last 48 h", () => {
    expect(facts(new Set([7]))).toBe(true);
  });
  it("is false when the caller has no fresh answer, or passes nothing", () => {
    expect(facts(new Set())).toBe(false);
    expect(facts(new Set([8]))).toBe(false);
    expect(facts()).toBe(false);
  });
});
