import { describe, expect, it } from "vitest";

import { EMPTY_REQUIREMENTS, type Requirements } from "@/components/agent/requirements";
import {
  addMonths,
  extendedUntil,
  fullZones,
  leadFits,
  leadMessage,
  monthsFor,
  reminderDue,
  subState,
} from "@/lib/monetize/subscription-pure";
import { zoneNamed } from "@/lib/geo/kigali-zones";

const remera = zoneNamed("Remera")!;
const need = (p: Partial<Requirements>): Requirements => ({ ...EMPTY_REQUIREMENTS, ...p });
const sub = { zoneSlugs: [remera.slug], priceMin: 200_000, stays: ["month"] };
const at = (s: string) => new Date(`${s}T10:00:00Z`);
const period = { freeUntil: at("2027-01-10"), paidUntil: null, cancelledAt: null };

describe("prices and periods", () => {
  it("reads the price list and refuses other amounts", () => {
    expect(monthsFor(20_000)).toBe(1);
    expect(monthsFor(40_000)).toBe(2);
    expect(monthsFor(50_000)).toBe(3);
    expect(monthsFor(100_000)).toBe(6);
    expect(monthsFor(15_000)).toBeNull();
    expect(monthsFor(0)).toBeNull();
  });

  it("clamps a month end", () => {
    expect(addMonths(at("2027-01-31"), 1).toISOString().slice(0, 10)).toBe("2027-02-28");
  });

  it("goes free → paid → lapsed, and cancelled wins", () => {
    const paid = { ...period, paidUntil: at("2027-02-10") };
    expect(subState(period, at("2026-12-20"))).toBe("free");
    expect(subState(paid, at("2027-01-20"))).toBe("paid");
    expect(subState(paid, at("2027-02-11"))).toBe("lapsed");
    expect(subState({ ...paid, cancelledAt: at("2027-01-15") }, at("2027-01-20"))).toBe("cancelled");
  });

  it("adds paid months after the running period, or from today once lapsed", () => {
    expect(extendedUntil(period, 1, at("2027-01-05"))).toEqual(at("2027-02-10"));
    expect(extendedUntil(period, 1, at("2027-03-01"))).toEqual(at("2027-04-01"));
  });

  it("reminds once, in the last five days", () => {
    expect(reminderDue({ ...period, remindedFor: null }, at("2027-01-01"))).toBe(false);
    expect(reminderDue({ ...period, remindedFor: null }, at("2027-01-06"))).toBe(true);
    expect(reminderDue({ ...period, remindedFor: period.freeUntil }, at("2027-01-07"))).toBe(false);
    expect(reminderDue({ ...period, remindedFor: null }, at("2027-01-11"))).toBe(false);
  });

  it("caps a zone at three active subscribers", () => {
    const one = { ...period, zoneSlugs: [remera.slug] };
    expect(fullZones([remera.slug], [one, one], at("2026-12-20"))).toEqual([]);
    expect(fullZones([remera.slug], [one, one, one], at("2026-12-20"))).toEqual([remera.slug]);
    expect(fullZones([remera.slug], [one, one, one], at("2027-02-01"))).toEqual([]);
  });
});

describe("which tenant is a subscriber's", () => {
  it("matches their zone", () => {
    expect(leadFits(sub, need({ neighbourhood: "Remera", maxPrice: 300_000 }))).toBe(true);
    expect(leadFits(sub, need({ district: remera.district }))).toBe(true);
  });

  it("leaves out another area, no area, a budget far below, and nightly stays", () => {
    expect(leadFits(sub, need({ neighbourhood: "Nyamirambo" }))).toBe(false);
    expect(leadFits(sub, need({ maxPrice: 300_000 }))).toBe(false);
    expect(leadFits(sub, need({ neighbourhood: "Remera", maxPrice: 100_000 }))).toBe(false);
    expect(leadFits(sub, need({ neighbourhood: "Remera", stay: "short" }))).toBe(false);
  });

  it("words the need in the broker's language with no tenant number", () => {
    const r = need({ neighbourhood: "Remera", bedrooms: 2, maxPrice: 300_000 });
    expect(leadMessage(r, "EN")).toContain("2-bedroom");
    expect(leadMessage(r, "RW")).toContain("ibyumba 2");
    expect(leadMessage(r, null)).not.toMatch(/\+?250\d{9}/);
  });
});
