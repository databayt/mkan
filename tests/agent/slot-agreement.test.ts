import { describe, expect, it } from "vitest";
import { DRIVER_SYSTEM, isSlotAgreement, slotOnAgreement } from "@/components/agent/driver-pure";

describe("a bare agreement after slots were offered", () => {
  it("reads every plain yes, whatever the case or punctuation", () => {
    for (const t of ["ok", "Ok", "OK.", "Okay!", "yes", "Yes!!", "yeah", "Sure", "fine", "sawa", "Sawa sawa", "yego", "Ego", "ni byiza", "Ni byiza!", "oui", "d'accord", "D’accord.", "نعم", "تمام", "👍", "👍👍", " ok \n"]) {
      expect(isSlotAgreement(t), t).toBe(true);
    }
  });

  it("is the whole message: anything else is the model's to read", () => {
    for (const t of ["", "  ", "ok but Thursday", "yes 2 please", "no", "maybe", "ok what about 14:00", "the second one", "2", "tomorrow 10am", "ok, how much is the commission?", "yego ejo saa yine"]) {
      expect(isSlotAgreement(t), t).toBe(false);
    }
    expect(isSlotAgreement(null)).toBe(false);
  });

  const now = new Date("2026-11-30T10:00:00Z");
  const offer = { at: ["2026-12-01T07:00:00.000Z", "2026-12-02T07:00:00.000Z"] };
  it("books the FIRST offered slot", () => {
    expect(slotOnAgreement("Ok", offer, { now, proposed: false, agentTurnsSince: 0 })).toBe(1);
    expect(slotOnAgreement("sawa", offer, { now, proposed: false, agentTurnsSince: 1 })).toBe(1);
  });
  it("does nothing without a live offer", () => {
    expect(slotOnAgreement("ok", null, { now, proposed: false, agentTurnsSince: 0 })).toBeNull();
    expect(slotOnAgreement("ok", offer, { now, proposed: true, agentTurnsSince: 0 })).toBeNull(); // already proposed
    expect(slotOnAgreement("ok", offer, { now, proposed: false, agentTurnsSince: 3 })).toBeNull(); // the offer is old news
    expect(slotOnAgreement("ok", { at: ["2026-11-29T07:00:00.000Z"] }, { now, proposed: false, agentTurnsSince: 0 })).toBeNull(); // the first time has passed
    expect(slotOnAgreement("ok", { at: [] }, { now, proposed: false, agentTurnsSince: 0 })).toBeNull();
  });
  it("leaves a message that names its own time to the model", () => {
    expect(slotOnAgreement("Wednesday works", offer, { now, proposed: false, agentTurnsSince: 0 })).toBeNull();
  });
});

describe("the driver prompt", () => {
  it("says a bare agreement books the first offered time", () => {
    expect(DRIVER_SYSTEM).toMatch(/bare agreement right after you offered times/);
    expect(DRIVER_SYSTEM).toMatch(/slot_index 1/);
  });
});
