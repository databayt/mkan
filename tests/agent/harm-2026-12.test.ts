/**
 * The chats of 1–15 December that made people angry (databayt/mkan#150), reworded with no personal data: each line here was
 * read or answered wrongly on the live line.
 */
import { describe, expect, it } from "vitest";
import { parseBrokerReply, readTakenWithOther } from "@/components/agent/broker-reply";
import { needsClassifier } from "@/components/agent/broker-read-pure";
import { hasNoneMessage, noBudgetYetLine, visitFeeMessage } from "@/components/agent/broker-message";
import { readViewingTime, viewingLabel } from "@/components/agent/deal-pure";
import { askPlaceMessage, lostReply, placeIn, saysLost, waitForPlaceLine } from "@/components/agent/meet-words-pure";
import { freeBookingConfirmed } from "@/components/agent/phrasebook-pure";
import { viewingBookedFreeBrokerMessage } from "@/components/agent/viewing-loop-pure";
import { locationText } from "../../scripts/wa/outbox-pure";

const LANGS = ["en", "rw", "fr", "sw", "ar"] as const;

describe("a broker's reply", () => {
  it.each(["Not still available", "It's not available", "not available anymore", "Now is taken"])("%s: gone, never free", (t) => {
    expect(parseBrokerReply(t)).toMatchObject({ gone: true, yes: false });
  });
  it("their own diary is not the home's", () => expect(parseBrokerReply("I'm not available today but it's available")).toMatchObject({ gone: false, yes: true }));
  it("being paid to show is not an answer about the home", () => {
    expect(parseBrokerReply("No problem!! We charge 10k to show properties")).toMatchObject({ gone: false, yes: false, feeTalk: true, visitFee: 10_000 });
    expect(parseBrokerReply("No viewing is 5k")).toMatchObject({ gone: false, feeTalk: true, visitFee: 5_000 });
    expect(parseBrokerReply("I don’t show properties for free!!")).toMatchObject({ gone: false, feeTalk: true, visitFee: null });
    expect(parseBrokerReply("Yes available, viewing is 5k")).toMatchObject({ yes: true, visitFee: 5_000 });
    expect(readTakenWithOther("No viewing is 5k").taken).toBe(false);
    expect(needsClassifier("I don't show properties for free", parseBrokerReply("I don't show properties for free"))).toBe(false);
  });
  it("'we don't have that' offers nothing", () => {
    expect(parseBrokerReply("Honestly we don’t have 4 bedrooms for 500k")).toMatchObject({ hasNone: true, price: null, bedrooms: null, yes: false });
    expect(parseBrokerReply("We don't have that but we have another one in Gikondo 2 bedrooms 200k")).toMatchObject({ hasNone: false, price: 200_000, bedrooms: 2 });
  });
  it("a home for sale is not free to rent", () => expect(parseBrokerReply("This house is for sale and it is still available")).toMatchObject({ yes: false, gone: true }));
  it("a plain no is still a no", () => expect(parseBrokerReply("No")).toMatchObject({ gone: true }));
});

describe("what the broker hears", () => {
  it("their fee is accepted and told to the tenant, never 'Thanks! We'll get back to you'", () => {
    for (const l of ["EN", "FR", "RW"]) {
      expect(visitFeeMessage("a", l, 10_000, true)).toMatch(/10k/);
      expect(visitFeeMessage("a", l, null, true)).toMatch(/\?/);
      expect(hasNoneMessage("a", l)).not.toMatch(/\?/);
    }
  });
  it("'Budget?' with none named is answered with the truth and the rent", () => expect(noBudgetYetLine("EN", 250_000)).toBe("The tenant hasn't named a budget yet; they asked about your home at 250k."));
});

describe("a viewing time", () => {
  const now = new Date("2026-12-07T14:40:00Z"); // Mon 7 Dec, 16:40 in Kigali
  const at = (t: string) => {
    const r = readViewingTime(t, now);
    return r ? ("at" in r ? viewingLabel(r.at, "en") : "asks") : null;
  };
  it("a day with its own hour wins over a loose word beside it", () => expect(at("Tuesday 9:00 AM would also work but preferably tonight")).toBe("Tue 8 Dec, 09:00"));
  it("the first of two is taken", () => expect(at("No, today at 05:00 Pm or tomorrow at 9:00 AM")).toBe("Mon 7 Dec, 17:00"));
  it("a date's number is not the hour", () => expect(at("Check Tuesday 8 Dec, 09:00 AM")).toBe("Tue 8 Dec, 09:00"));
  it("an hour gone today is asked about, never moved a week on", () => expect(at("Today 9:00 AM")).toBe("asks"));
  it("a weekday whose hour has gone is next week's", () => expect(at("Monday 10am")).toBe("Mon 14 Dec, 10:00"));
});

describe("the meeting place", () => {
  it("a shared WhatsApp location is the place", () => {
    const link = locationText({ locationMessage: { degreesLatitude: -1.975214, degreesLongitude: 30.075386, name: "Blue gate" } });
    expect(link).toBe("https://maps.google.com/?q=-1.975214,30.075386 (Blue gate)");
    expect(placeIn(link!)).toBe("https://maps.google.com/?q=-1.975214,30.075386 (Blue gate)");
    expect(placeIn("https://maps.app.goo.gl/abc123")).toBe("https://maps.app.goo.gl/abc123");
    expect(locationText({ conversation: "hi" })).toBeNull();
  });
  it("a landmark is a place, a question is not", () => {
    expect(placeIn("Ok, near Simba supermarket")).toBe("near Simba supermarket");
    expect(placeIn("Are you near the house?")).toBeNull();
  });
  it("with only an area known the tenant is told to wait, and the broker is asked", () => {
    const m = { title: "2-bedroom in Gikondo", label: "Wed 16 Dec, 10:30", broker: "Eric", phone: "+250720000019", where: "Gikondo", exact: false };
    for (const l of LANGS) expect(freeBookingConfirmed(l, m)).toContain(waitForPlaceLine(l));
    expect(freeBookingConfirmed("en", m)).not.toMatch(/confirmed/i);
    expect(freeBookingConfirmed("en", { ...m, exact: true })).not.toContain("set off");
    const v = { en: "Wed 16 Dec, 10:30", tenant: "+250720000019" };
    expect(viewingBookedFreeBrokerMessage({ ...v, spot: { kind: "area", text: "Gikondo" } })).toMatch(/send the house's location/);
    expect(viewingBookedFreeBrokerMessage({ ...v, spot: { kind: "place", text: "near Simba" } })).not.toMatch(/send the house's location/);
  });
  it.each(["I can't find the house", "We're not reaching since 2 pm", "The house is very far", "Share address", "What’s the name of the place?", "Where is it exactly?", "nabuze inzu", "je ne trouve pas la maison"])("'%s' is a lost tenant", (t) => expect(saysLost(t)).toBe(true));
  it.each(["Yes thanks", "Is it furnished?", "Can't find a cheaper one?", "Tomorrow 10am"])("'%s' is not", (t) => expect(saysLost(t)).toBe(false));
  it("a lost tenant gets the broker's number and never a distance", () => {
    for (const l of LANGS) {
      const t = lostReply(l, { place: null, broker: "Eric +250720000019" });
      expect(t).toContain("+250720000019");
      expect(t).not.toMatch(/\bkm\b|minutes|Mkan/i);
    }
    for (const l of ["EN", "FR", "RW"]) expect(askPlaceMessage({ lang: l, title: "K1", when: "now", now: true })).toMatch(/WhatsApp/);
  });
});
