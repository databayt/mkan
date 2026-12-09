/** Free mode's pure rules and words (viewing-loop-pure.ts, phrasebook-pure.ts), databayt/mkan#128. */
import { describe, expect, it } from "vitest";
import { freeBookedReply, freeBookingConfirmed, freeCounterToTenant, freeTimeAlt, tookItAsk, tookItThanks } from "@/components/agent/phrasebook-pure";
import { BOOKED_MARK_TTL_MS, FREE_SLOT_OPTS, freeThreshold, freshYes, liveMarks, nextSlot, repHours, slotVerdict, viewingBookedFreeBrokerMessage, viewingMode } from "@/components/agent/viewing-loop-pure";

const kigali = (s: string) => new Date(`${s}:00+02:00`);
const LANGS = ["en", "rw", "fr", "ar", "sw"] as const;

describe("MKAN_VIEWING_MODE", () => {
  it("is free unless it says rep", () => {
    expect(viewingMode(undefined)).toBe("free");
    expect(viewingMode("")).toBe("free");
    expect(viewingMode("nonsense")).toBe("free");
    expect(viewingMode("rep")).toBe("rep");
    expect(viewingMode(" REP ")).toBe("rep");
  });
  it("free skips the gap and days off but keeps hours and days", () => {
    const askable = kigali("2026-11-16T08:00");
    const busy = [kigali("2026-11-17T10:30")];
    const off = new Set(["2026-11-17"]);
    expect(slotVerdict(kigali("2026-11-17T10:00"), askable, busy, repHours(), { off })).not.toBe("ok");
    expect(slotVerdict(kigali("2026-11-17T10:00"), askable, busy, repHours(), FREE_SLOT_OPTS)).toBe("ok");
    expect(slotVerdict(kigali("2026-11-22T10:00"), askable, [], repHours(), FREE_SLOT_OPTS)).toBe("hours"); // a Sunday
    expect(slotVerdict(kigali("2026-11-17T20:00"), askable, [], repHours(), FREE_SLOT_OPTS)).toBe("hours");
    expect(nextSlot(kigali("2026-11-22T10:00"), askable, [], repHours(), FREE_SLOT_OPTS)).toEqual(kigali("2026-11-23T09:00"));
  });
});

describe("freeThreshold", () => {
  it("is 20 viewings by default and reports, never switches", () => {
    expect(freeThreshold(0, undefined)).toEqual({ limit: 20, booked: 0, reached: false });
    expect(freeThreshold(19, undefined)).toEqual({ limit: 20, booked: 19, reached: false });
    expect(freeThreshold(20, undefined)).toEqual({ limit: 20, booked: 20, reached: true });
  });
  it("reads MKAN_FREE_UNTIL_VIEWINGS and ignores nonsense", () => {
    expect(freeThreshold(5, "5")).toEqual({ limit: 5, booked: 5, reached: true });
    expect(freeThreshold(5, "abc").limit).toBe(20);
    expect(freeThreshold(5, "0").limit).toBe(20);
    expect(freeThreshold(-3, undefined).booked).toBe(0);
  });
});

describe("a broker's yes is fresh for 72 h", () => {
  const now = kigali("2026-11-16T10:00");
  it("books inside the window, asks outside it or with no yes on record", () => {
    expect(freshYes(kigali("2026-11-16T08:00"), now)).toBe(true);
    expect(freshYes(kigali("2026-11-13T10:30"), now)).toBe(true);
    expect(freshYes(kigali("2026-11-13T09:00"), now)).toBe(false);
    expect(freshYes(null, now)).toBe(false);
    expect(freshYes(undefined, now)).toBe(false);
  });
  it("keeps a booked viewing's mark until 12 h after its time", () => {
    const mark = { taskId: "t", listingId: 7, tenant: "+250", lang: "en" as const, at: kigali("2026-11-17T10:00").toISOString(), bookedAt: now.toISOString(), visitId: 1 };
    expect(liveMarks([mark], kigali("2026-11-17T21:00"))).toHaveLength(1);
    expect(liveMarks([mark], new Date(Date.parse(mark.at) + BOOKED_MARK_TTL_MS + 1))).toHaveLength(0);
  });
});

describe("the words", () => {
  const meet = { title: "2-bed in Kibagabaga", label: "Tue 17 Nov, 10:00", broker: "Eric", phone: "+250720000011", where: "📍 https://maps.google.com/?q=-1.9,30.1" };
  it("name the broker and the meeting point to the tenant, in all five languages, and promise no Mkan person", () => {
    for (const lang of LANGS) {
      const t = freeBookingConfirmed(lang, meet);
      expect(t, lang).toContain("Eric +250720000011");
      expect(t, lang).toContain("maps.google.com");
      expect(t, lang).toContain("Tue 17 Nov, 10:00");
      expect(t, lang).not.toMatch(/Osman|from Mkan|de Mkan|wa Mkan|wo muri Mkan|من مكان|fee|commission|share/i);
      expect(freeBookedReply(lang, meet), lang).toContain("Tue 17 Nov, 10:00");
      expect(freeCounterToTenant(lang, meet), lang).toContain("Tue 17 Nov, 10:00");
      expect(freeTimeAlt(lang, { label: "Sun", alt: "Mon" }), lang).toContain("Mon");
      expect(tookItAsk(lang, "K7"), lang).toContain("K7");
      expect(tookItAsk(lang, "K7"), lang).not.toMatch(/\b1\s*[=:-]/); // a question, not a menu
      expect(tookItThanks(lang, true).length, lang).toBeGreaterThan(5);
      expect(tookItThanks(lang, false).length, lang).toBeGreaterThan(5);
    }
  });
  it("tell the broker, not ask: time, tenant name + number, 'reply with another time', no fee or terms", () => {
    const base = { en: "Tue 17 Nov, 10:00", rw: "Kuwa kabiri 17 Ugu, 10:00", fr: "mar. 17 nov., 10:00", tenant: "+250720000019", tenantName: "Aline" };
    const en = viewingBookedFreeBrokerMessage({ ...base, lang: "EN" });
    expect(en).toContain("Booked, thank you: Tue 17 Nov, 10:00");
    expect(en).toContain("Aline +250720000019");
    expect(en).toContain("reply with another time");
    expect(en).not.toMatch(/1 = yes|Mkan|share|commission|deposit|\?/i);
    expect(viewingBookedFreeBrokerMessage({ ...base, lang: "FR" })).toContain("mar. 17 nov., 10:00");
    expect(viewingBookedFreeBrokerMessage({ ...base, lang: "FR" })).not.toMatch(/Mkan/);
    const rw = viewingBookedFreeBrokerMessage({ ...base, lang: "RW" });
    expect(rw).toContain("Kuwa kabiri 17 Ugu, 10:00");
    expect(rw).not.toContain("Booked, thank you"); // one language (2026-12-09), as every broker message
    expect(viewingBookedFreeBrokerMessage({ ...base, tenantName: null })).toContain("The tenant: +250720000019");
  });
});
