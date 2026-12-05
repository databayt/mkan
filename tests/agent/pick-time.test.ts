import { describe, expect, it } from "vitest";

import { parseWebTime, pickPendingTenantLine, pickTimeQuestion, readPickTime, timeToCarry } from "@/components/agent/pick-time-pure";
import { buildViewingDecision } from "@/components/agent/viewing-decision";

const now = new Date("2026-12-05T08:00:00Z");
const at = "2026-12-08T08:00:00.000Z";

describe("the viewing time asked at the pick", () => {
  it("is asked in ar, en and rw", () => {
    expect(pickTimeQuestion("en")).toMatch(/when would you like to see it/i);
    expect(pickTimeQuestion("ar")).toContain("متى");
    expect(pickTimeQuestion("rw")).toContain("ryari");
  });

  it("counts as answered by the broker's yes only when their message named that very time", () => {
    expect(readPickTime({ wantedAt: at })).toEqual({ at: new Date(at), carried: false });
    expect(readPickTime({ wantedAt: at, carriedAt: at })?.carried).toBe(true);
    expect(readPickTime({ wantedAt: "2026-12-09T08:00:00.000Z", carriedAt: at })?.carried).toBe(false);
    expect(readPickTime({})).toBeNull();
  });

  it("goes into the ask only for a single home and a time still ahead", () => {
    expect(timeToCarry([{ listingId: 1, need: { wantedAt: at } }], now)?.toISOString()).toBe(at);
    expect(timeToCarry([{ listingId: 1, need: { wantedAt: at } }, { listingId: 2, need: {} }], now)).toBeNull();
    expect(timeToCarry([{ listingId: 1, need: { wantedAt: "2026-12-01T08:00:00.000Z" } }], now)).toBeNull();
  });

  it("reads /find's optional field as Kigali time and drops what cannot be a viewing", () => {
    expect(parseWebTime("2026-12-08T10:00", now)?.toISOString()).toBe(at);
    for (const bad of ["", "2026-12-08T22:00", "2026-12-01T10:00", "2027-03-01T10:00", "tomorrow"]) expect(parseWebTime(bad, now)).toBeNull();
  });

  it("never says booked before the Yes, and the Yes says the broker agreed", () => {
    expect(pickPendingTenantLine("en", "Tue 8 Dec, 10:00")).not.toMatch(/\bbooked\b/i);
    const d = buildViewingDecision({ taskId: "cmxa43x5a000bibicnsuybtru", listingId: 7, at: new Date(at), agreed: null, brokerSaidYes: true });
    expect(d?.ask).toContain("said yes");
  });
});
