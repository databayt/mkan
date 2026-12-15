/** What a broker never gets (databayt/mkan#153): our own ideas on a Sunday, a third message with no word back. */
import { describe, expect, it } from "vitest";
import { isOurIdea, planOutbox, sundayMsBetween, type OutboxRow } from "../../scripts/wa/outbox-pure";

const SUN = new Date("2026-12-20T09:00:00Z");
const MON = new Date("2026-12-21T09:00:00Z");
const TO = "+250788000002";
let n = 0;
const row = (label: string, createdAt: Date, kind: OutboxRow["kind"] = "BROKER_REQUEST", to = TO): OutboxRow => ({ id: `r${++n}`, kind, to, brokerId: null, createdAt, label }) as OutboxRow;
const plan = (now: Date, rows: OutboxRow[], more: object = {}) => planOutbox({ now, rows, sentToday: 0, lastSentAt: new Map(), optedOutBrokers: new Set(), cap: 40, ...more });
const why = (p: ReturnType<typeof plan>) => p.hold.map((h) => h.reason);

describe("Sunday", () => {
  it("holds what Mkan starts, not the home a tenant just picked, nor a tenant's own message", () => {
    expect(why(plan(SUN, [row("brief:x", SUN, "BROKER_ASK")]))).toEqual(["broker-sunday"]);
    expect(why(plan(SUN, [row("auto-nudge:x", SUN)]))).toEqual(["broker-sunday"]);
    expect(plan(SUN, [row("@handle", SUN)]).send).toHaveLength(1);
    expect(plan(SUN, [row("connected", SUN, "TENANT_ALERT")]).send).toHaveLength(1);
  });
  it("a broker who wrote today is in a conversation", () => {
    expect(plan(SUN, [row("auto-nudge:x", SUN)], { wroteToday: new Set(["250788000002"]) }).send).toHaveLength(1);
  });
  it("the wait does not make it stale on Monday", () => {
    const sat = new Date("2026-12-19T16:00:00Z");
    expect(sundayMsBetween(sat, MON)).toBe(24 * 3_600_000);
    expect(plan(MON, [row("brief:x", sat, "BROKER_ASK")]).send).toHaveLength(1);
    expect(plan(MON, [row("@handle", sat)]).skip).toHaveLength(1);
  });
});

describe("two in a day with no word back", () => {
  const two = { unansweredToday: new Map([["250788000002", 2]]) };
  it("is the limit, for a nudge and an ask alike", () => {
    expect(why(plan(MON, [row("auto-viewing-ask:7", MON), row("auto-nudge:x", MON)], two))).toEqual(["broker-unanswered", "broker-unanswered"]);
  });
  it("counts the ones sent in this very run", () => {
    const p = plan(MON, [row("auto-a", MON), row("auto-b", MON), row("auto-c", MON)]);
    expect([p.send.length, why(p)]).toEqual([2, ["broker-unanswered"]]);
  });
  it("never holds a booking, a cancelled visit or a number they asked for", () => {
    for (const l of ["auto-viewing-booked:7", "auto-viewing-taken:7", "auto-connected"]) expect(plan(MON, [row(l, MON)], two).send).toHaveLength(1);
  });
  it("is per broker", () => expect(plan(MON, [row("@other", MON, "BROKER_REQUEST", "+250788000003")], two).send).toHaveLength(1));
});

it("an ask about a home is not our idea; a demand brief is", () => {
  expect([isOurIdea({ kind: "BROKER_REQUEST", label: "pick:@x" }), isOurIdea({ kind: "BROKER_ASK", label: null }), isOurIdea({ kind: "TENANT_ALERT", label: "connect-check" })]).toEqual([false, true, false]);
});

it("a tenant waiting for an answer: held to the morning, it still goes, rested broker or not", () => {
  const before = new Date(MON.getTime() - 23 * 3_600_000 + 24 * 3_600_000 * 2);
  const now = new Date(before.getTime() + 23 * 3_600_000);
  const resting = new Map([["250788000002", "broker-resting" as const]]);
  expect(plan(now, [row("connect-ask:7", before)], { resting }).send).toHaveLength(1);
  expect(plan(now, [row("auto-viewing-ask:7", before)]).send).toHaveLength(1);
  expect(plan(now, [row("@handle", before)]).skip).toHaveLength(1);
});
