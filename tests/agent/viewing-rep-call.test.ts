/**
 * The call card (2026-12-05). 33 tenants in four days, six picked a viewing time, none was booked: a viewing books only on
 * the broker's yes and the brokers never answered. Mkan's person goes to every viewing for the first ten deals, so after
 * two daytime hours of silence he is sent ONE card per home per day with the broker to phone. Pure rules only; the sends
 * are viewing-loop.ts.
 */
import { describe, expect, it } from "vitest";
import { CHASE_AWAKE_HOURS, repCallCards, repCallLabel, repCallMessage, silentPicks, sweepPlan, VIEWING_ASK_TTL_MS } from "@/components/agent/viewing-loop-pure";

const h = 3_600_000;
// Fri 4 Dec 2026, 14:00 Kigali (12:00Z): inside the send window.
const now = new Date("2026-12-04T12:00:00Z");
const ago = (hours: number) => new Date(now.getTime() - hours * h);
const ahead = (hours: number) => new Date(now.getTime() + hours * h);

describe("the call card words", () => {
  it("names the home, the broker, the tenant's time and how many wait, and ends on 'call them'", () => {
    const body = repCallMessage({ rep: "Osman", title: "2-bed in Kimironko", ref: "K7106", broker: { name: "Valens", phone: "+250788000111", handle: "valens766" }, en: "Sat 5 Dec, 09:00", tenants: 5, why: "free" });
    expect(body).toContain("Osman");
    expect(body).toContain("2-bed in Kimironko (K7106)");
    expect(body).toContain("Valens · +250788000111 · @valens766");
    expect(body).toContain("Sat 5 Dec, 09:00");
    expect(body).toContain("5 tenants wait on this home");
    expect(body).toContain("They have not said if it is free. Call them.");
    expect(body.split("\n").length).toBeLessThanOrEqual(4);
  });

  it("says the time was not confirmed when the broker had said the home is free, and one tenant in the singular", () => {
    const body = repCallMessage({ rep: "Osman", title: "Room", ref: "K1", broker: { phone: "+250788000111" }, en: "Sat 5 Dec, 09:00", tenants: 1, why: "time" });
    expect(body).toContain("1 tenant waits on this home");
    expect(body).toContain("They have not confirmed the time. Call them.");
  });

  it("with no broker on record it says so instead of printing nothing", () => {
    expect(repCallMessage({ rep: "Osman", title: "Room", ref: "K1", broker: null, en: "Sat", tenants: 1, why: "free" })).toContain("no number on record");
  });

  it("the label is one per home per Kigali day", () => {
    expect(repCallLabel(7106, "2026-12-04")).toBe("rep-call:7106:2026-12-04");
  });
});

describe("the sweep plan gains a call-rep step and loses nothing", () => {
  const base = { askedAt: now, chased: false, tenantTold: false, awakeMs: 0, ageMs: 0, inWindow: true, stage: "time" as const };
  it("at two daytime hours the card is due once; without the flag the nudge is unchanged", () => {
    expect(sweepPlan({ ...base, awakeMs: (CHASE_AWAKE_HOURS - 1) * h, ageMs: 2 * h, callRep: true })).toBe("wait");
    expect(sweepPlan({ ...base, awakeMs: CHASE_AWAKE_HOURS * h, ageMs: 3 * h, callRep: true })).toBe("call-rep");
    expect(sweepPlan({ ...base, awakeMs: CHASE_AWAKE_HOURS * h, ageMs: 3 * h, callRep: false })).toBe("chase");
    expect(sweepPlan({ ...base, awakeMs: CHASE_AWAKE_HOURS * h, ageMs: 3 * h })).toBe("chase");
  });
  it("never at night, never while the tenant owes the answer, and an old ask is dropped", () => {
    expect(sweepPlan({ ...base, awakeMs: 5 * h, ageMs: 5 * h, callRep: true, inWindow: false })).toBe("wait");
    expect(sweepPlan({ ...base, awakeMs: 5 * h, ageMs: 5 * h, callRep: true, stage: "tenant" })).toBe("wait");
    expect(sweepPlan({ ...base, awakeMs: 5 * h, ageMs: VIEWING_ASK_TTL_MS, callRep: true })).toBe("drop");
  });
});

describe("picks made before any broker said the home is free (K7106)", () => {
  const pick = (taskId: string, listingId: number, pickedHoursAgo: number, atHoursAhead = 20) => ({ taskId, listingId, at: ahead(atHoursAhead), pickedAt: ago(pickedHoursAgo) });
  const none = new Set<number>();

  it("is due after two daytime hours from the pick, not from the ask", () => {
    expect(silentPicks([pick("a", 7106, 1)], { now, answered: none }).due.size).toBe(0);
    expect([...silentPicks([pick("a", 7106, 2.5)], { now, answered: none }).due]).toEqual([7106]);
  });

  it("a home whose broker said yes belongs to the time ask, a booked tenant and a past time are not waiting, a stale pick is dropped", () => {
    const picks = [pick("a", 1, 5), pick("b", 2, 5), pick("c", 3, 5, -1), pick("d", 4, 49)];
    const r = silentPicks(picks, { now, answered: new Set([1]), booked: new Set(["b:2"]) });
    expect(r.waits).toEqual([]);
    expect(r.due.size).toBe(0);
  });

  it("five tenants on one home become one card: the soonest time and five chats, joined or not", () => {
    const picks = ["a", "b", "c", "d", "e"].map((t, i) => pick(t, 7106, 3 + i, 10 + i)).concat(pick("a", 7106, 2.5, 30));
    const { waits, due } = silentPicks(picks, { now, answered: none });
    const cards = repCallCards(waits, due, now);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ listingId: 7106, tenants: 5 });
    expect(cards[0]!.at.getTime()).toBe(ahead(10).getTime());
  });

  it("a home that is not due gets no card, even with tenants waiting", () => {
    const { waits } = silentPicks([pick("a", 7106, 1)], { now, answered: none });
    expect(repCallCards(waits, new Set(), now)).toEqual([]);
  });
});
