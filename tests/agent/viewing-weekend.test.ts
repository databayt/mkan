/**
 * The second time offered is a weekend one (2027-01-01, docs/demand.md E4), and a tenant who answers with that
 * day in their own language is read as meaning it.
 */
import { describe, expect, it, vi } from "vitest";
import { dealSlotsAskLine, readViewingTime, viewingLabel } from "@/components/agent/deal-pure";
import { FREE_SLOT_OPTS, pickSlots, repHours } from "@/components/agent/viewing-loop-pure";

vi.mock("@/lib/db", () => ({ db: {} }));

const hours = repHours("9-18", "1-6");
const labels = (now: string, off: string[] = [], h = hours, lang: "en" | "ar" | "rw" | "fr" = "en") =>
  pickSlots(new Date(now), [], { ...FREE_SLOT_OPTS, off: new Set(off) }, 2, h).map((s) => viewingLabel(s, lang));

// Monday 4 Jan 2027, 10:00 Kigali.
const MON = "2027-01-04T08:00:00Z";

describe("the two times offered", () => {
  it("keeps the nearest time first and offers Saturday second", () => {
    expect(labels(MON)).toEqual(["Mon 4 Jan, 12:00", "Sat 9 Jan, 10:00"]);
  });
  it.each([
    ["en", "Sat 9 Jan, 10:00"],
    ["ar", "السبت 9 Jan, 10:00"],
    ["rw", "Gatandatu 9 Jan, 10:00"],
    ["fr", "samedi 9 janvier à 10:00"],
  ] as const)("says Saturday in %s, and the tenant's copy of it is read back", (lang, saturday) => {
    const slots = labels(MON, [], hours, lang);
    expect(slots[1]).toBe(saturday);
    expect(dealSlotsAskLine(lang, slots, "Osman")).toContain(saturday);
    expect(readViewingTime(saturday, new Date(MON))).toEqual({ at: new Date("2027-01-09T08:00:00Z") });
  });
  it("waits for Umuganda to end on a month's last Saturday", () => {
    expect(labels("2027-01-25T08:00:00Z")[1]).toBe("Sat 30 Jan, 12:00");
  });
  it("offers a weekday after a Saturday first time", () => {
    // Friday 8 Jan, 17:00: too late for today.
    expect(labels("2027-01-08T15:00:00Z")).toEqual(["Sat 9 Jan, 09:00", "Mon 11 Jan, 09:00"]);
  });
  it("falls back to the next day when no weekend is allowed or near", () => {
    expect(labels(MON, [], repHours("9-18", "1-5"))).toEqual(["Mon 4 Jan, 12:00", "Tue 5 Jan, 09:00"]);
    expect(labels(MON, ["2027-01-09"])).toEqual(["Mon 4 Jan, 12:00", "Tue 5 Jan, 09:00"]);
  });
});

describe("a Saturday typed by hand", () => {
  it.each(["Saturday 10am", "samedi à 10h", "ku wa gatandatu saa yine", "kuwa gatandatu saa yine", "السبت 10 صباحا", "Jumamosi saa nne"])("%s", (said) => {
    expect(readViewingTime(said, new Date(MON))).toEqual({ at: new Date("2027-01-09T08:00:00Z") });
  });
  it("does not take a Saturday that was turned down", () => {
    expect(readViewingTime("مش السبت، 10 صباحا", new Date(MON))).toEqual({ at: new Date("2027-01-05T08:00:00Z") });
  });
  it.each(["siwezi Jumamosi saa nne", "Jumamosi siwezi, saa nne", "si Jumamosi, saa nne", "sinzaboneka ku wa gatandatu saa yine", "ما بقدر السبت 10 صباحا", "لا أستطيع السبت 10 صباحا", "السبت ما بقدر، 10 صباحا"])("no booking from %s", (said) => {
    expect(readViewingTime(said, new Date(MON))).toBeNull();
  });
  it("takes the other day named beside a refused one", () => {
    expect(readViewingTime("siwezi Jumamosi, Jumatatu saa nne", new Date("2027-01-05T08:00:00Z"))).toEqual({ at: new Date("2027-01-11T08:00:00Z") });
  });
});
