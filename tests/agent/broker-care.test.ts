// @vitest-environment node
/**
 * Care for brokers (Track E, 2026-12-09): batch per broker, caps, hours, value first, opt-out. Prod evidence this answers:
 * in 7 days 38 brokers got 107 asks (12 to one broker) and 92 messages expired unsent ("stale: queued over 18 h") and were
 * counted as broker silence. The last block simulates one week per broker, before (an ask per tenant, sent as it comes)
 * and after (planBatches + mayAsk), and checks the caps hold.
 */
import { describe, expect, it, vi } from "vitest";
import { writeFileSync } from "node:fs";

vi.mock("@/lib/db", () => ({ db: {} }));

import {
  batchMessage,
  bookedThanks,
  digestDue,
  followUpMessage,
  homeClosed,
  inBrokerHours,
  mayAsk,
  monthlyDigest,
  needPhrase,
  nextSendAt,
  planBatches,
  readBrokerSaid,
  readsOptOut,
  restRankPenalty,
  restedUntil,
  workingHoursBetween,
  REST_RANK_PENALTY,
  type BrokerHistory,
  type QueuedAsk,
} from "@/components/agent/broker-care-pure";

const at = (iso: string) => new Date(`${iso}+02:00`); // Kigali is UTC+2 all year
// 2026-12-07 is a Monday.
const MON = "2026-12-07";
const hist = (over: Partial<BrokerHistory> = {}): BrokerHistory => ({ sent: [], said: [], ...over });

describe("hours: 08:00 to 19:00 Kigali, Monday to Saturday, Sunday only after they wrote", () => {
  it("opens at 08:00 and closes at 19:00", () => {
    expect(inBrokerHours(at(`${MON}T07:59`))).toBe(false);
    expect(inBrokerHours(at(`${MON}T08:00`))).toBe(true);
    expect(inBrokerHours(at(`${MON}T18:59`))).toBe(true);
    expect(inBrokerHours(at(`${MON}T19:00`))).toBe(false);
  });
  it("Saturday works; Sunday is quiet unless they wrote first that day", () => {
    expect(inBrokerHours(at("2026-12-12T10:00"))).toBe(true);
    expect(inBrokerHours(at("2026-12-13T10:00"))).toBe(false);
    expect(inBrokerHours(at("2026-12-13T10:00"), true)).toBe(true);
    expect(inBrokerHours(at("2026-12-13T21:00"), true)).toBe(false);
  });
  it("an ask out of hours waits for the next opening and does not expire", () => {
    expect(nextSendAt(at(`${MON}T07:00`))).toEqual(at(`${MON}T08:00`));
    expect(nextSendAt(at(`${MON}T20:30`))).toEqual(at("2026-12-08T08:00"));
    expect(nextSendAt(at("2026-12-12T19:30"))).toEqual(at("2026-12-14T08:00")); // Saturday night: Monday, never Sunday
    expect(nextSendAt(at("2026-12-13T10:00"))).toEqual(at("2026-12-14T08:00"));
    expect(nextSendAt(at("2026-12-13T10:00"), true)).toEqual(at("2026-12-13T10:00"));
    expect(nextSendAt(at(`${MON}T10:00`))).toEqual(at(`${MON}T10:00`));
  });
  it("counts working hours only, skipping nights and Sundays", () => {
    expect(workingHoursBetween(at(`${MON}T09:00`), at(`${MON}T15:00`))).toBe(6);
    expect(workingHoursBetween(at(`${MON}T17:00`), at("2026-12-08T09:00"))).toBe(3); // 2 h + 1 h
    expect(workingHoursBetween(at("2026-12-12T17:00"), at("2026-12-14T09:00"))).toBe(3); // Sunday is not a working day
    expect(workingHoursBetween(at(`${MON}T10:00`), at(`${MON}T09:00`))).toBe(0);
  });
});

describe("opt-out, in five languages", () => {
  const stops = ["stop", "STOP", "please stop", "don't send me messages", "not interested", "hagarika", "ntimwongere", "arrêtez", "ne m'envoyez plus", "pas intéressé", "sipendezwi", "acha kunitumia", "لا ترسل", "غير مهتم", "stop sending me these", "unsubscribe"];
  const goes = ["yes it's free", "free", "taken", "tomorrow 10am", "still available", "Muraho", "no", "what is the budget?", "how many clients do you have?"];
  it("reads every way of saying stop", () => {
    for (const t of stops) expect(readsOptOut(t), t).toBe(true);
  });
  it("does not read an answer as a stop", () => {
    for (const t of goes) expect(readsOptOut(t), t).toBe(false);
  });
  it("a broker who said stop is never asked again, whatever else is true", () => {
    const h = hist({ said: [{ at: at(`${MON}T10:00`), kind: "other", text: "stop" }] });
    expect(mayAsk(h, { homeId: 1 }, at("2026-12-09T10:00"))).toMatchObject({ ok: false, reason: "opted-out" });
    expect(mayAsk(hist({ optedOut: true }), { homeId: 1 }, at(`${MON}T10:00`))).toMatchObject({ ok: false, reason: "opted-out" });
  });
  it("short plain replies are understood: yes, free, taken, no, a time", () => {
    expect(readBrokerSaid("yes", at(`${MON}T10:00`), 1).kind).toBe("free");
    expect(readBrokerSaid("free", at(`${MON}T10:00`), 1).kind).toBe("free");
    expect(readBrokerSaid("taken", at(`${MON}T10:00`), 1).kind).toBe("taken");
    expect(readBrokerSaid("byaragiye", at(`${MON}T10:00`), 1).kind).toBe("taken");
    expect(readBrokerSaid("no", at(`${MON}T10:00`), 1).kind).toBe("no");
    expect(readBrokerSaid("tomorrow 10am works", at(`${MON}T10:00`), 1).kind).toBe("other");
  });
});

describe("the caps", () => {
  const sent = (h: number, homes = [1], kind: "ask" | "follow-up" = "ask", day = MON) => ({ at: at(`${day}T${String(h).padStart(2, "0")}:00`), kind, homes });

  it("at most 2 messages a broker a day", () => {
    const h = hist({ sent: [sent(9), sent(11, [2])], said: [{ at: at(`${MON}T13:00`), kind: "other", text: "ok" }] });
    expect(mayAsk(h, { homeId: 3 }, at(`${MON}T14:00`))).toMatchObject({ ok: false, reason: "day-cap", until: at("2026-12-08T08:00") });
    expect(mayAsk(hist({ sent: [sent(9)] }), { homeId: 3 }, at(`${MON}T14:00`))).toEqual({ ok: true });
  });

  it("a follow-up only after 6 working hours, once per home", () => {
    const h = hist({ sent: [sent(9)] });
    expect(mayAsk(h, { homeId: 1, followUp: true }, at(`${MON}T12:00`))).toMatchObject({ ok: false, reason: "follow-up-too-soon" });
    expect(mayAsk(h, { homeId: 1, followUp: true }, at(`${MON}T15:00`))).toEqual({ ok: true });
    const again = hist({ sent: [sent(9), sent(15, [1], "follow-up")], said: [{ at: at(`${MON}T16:00`), kind: "other", text: "I will check" }] });
    expect(mayAsk(again, { homeId: 1, followUp: true }, at("2026-12-09T09:00"))).toMatchObject({ ok: false, reason: "follow-up-used" });
    // An ask and its follow-up both unanswered count as two unanswered: the broker rests.
    expect(mayAsk(hist({ sent: [sent(9), sent(15, [1], "follow-up")] }), { homeId: 2 }, at("2026-12-09T09:00"))).toMatchObject({ ok: false, reason: "rest" });
  });

  it("the 6 hours are working hours: an ask at 17:00 is chased the next day after 14:00, not at 23:00", () => {
    const h = hist({ sent: [sent(17)] });
    const v = mayAsk(h, { homeId: 1, followUp: true }, at(`${MON}T18:30`));
    expect(v).toMatchObject({ ok: false, reason: "follow-up-too-soon" });
    expect(mayAsk(h, { homeId: 1, followUp: true }, at("2026-12-08T12:00"))).toEqual({ ok: true }); // 2 h that evening + 4 h
    expect(mayAsk(h, { homeId: 1, followUp: true }, at("2026-12-08T11:00"))).toMatchObject({ ok: false, reason: "follow-up-too-soon", until: at("2026-12-08T12:00") });
  });

  it("never chases after taken or no", () => {
    for (const kind of ["taken", "no"] as const) {
      const h = hist({ sent: [sent(9)], said: [{ at: at(`${MON}T10:00`), kind, homeId: 1 }] });
      expect(homeClosed(h, 1)).toBe(true);
      expect(mayAsk(h, { homeId: 1, followUp: true }, at("2026-12-09T10:00"))).toMatchObject({ ok: false, reason: "closed-home" });
      expect(mayAsk(h, { homeId: 1 }, at("2026-12-09T10:00"))).toMatchObject({ ok: false, reason: "closed-home" });
      expect(mayAsk(h, { homeId: 2 }, at("2026-12-09T10:00"))).toEqual({ ok: true }); // another home of theirs is fine
    }
  });

  it("no chase after a yes either", () => {
    const h = hist({ sent: [sent(9)], said: [{ at: at(`${MON}T10:00`), kind: "free", homeId: 1 }] });
    expect(mayAsk(h, { homeId: 1, followUp: true }, at("2026-12-09T10:00"))).toMatchObject({ ok: false, reason: "answered" });
  });

  it("after 2 unanswered asks in 7 days the broker rests 7 days, and their homes rank lower meanwhile", () => {
    const h = hist({ sent: [sent(9, [1]), sent(10, [2], "ask", "2026-12-08")] });
    const now = at("2026-12-09T10:00");
    expect(restedUntil(h, now)).toEqual(new Date(at("2026-12-08T10:00").getTime() + 7 * 86_400_000));
    expect(mayAsk(h, { homeId: 3 }, now)).toMatchObject({ ok: false, reason: "rest" });
    expect(restRankPenalty(h, now)).toBe(REST_RANK_PENALTY);
    // After the rest, or once they answered, they are asked again and rank normally.
    expect(mayAsk(h, { homeId: 3 }, at("2026-12-16T10:00"))).toEqual({ ok: true });
    expect(restRankPenalty(h, at("2026-12-16T10:00"))).toBe(0);
    const answered = hist({ sent: h.sent, said: [{ at: at("2026-12-08T12:00"), kind: "other", text: "I'll check" }] });
    expect(restedUntil(answered, now)).toBeNull();
    expect(restRankPenalty(answered, now)).toBe(0);
  });

  it("an out-of-hours ask is held until 08:00, not dropped", () => {
    expect(mayAsk(hist(), { homeId: 1 }, at(`${MON}T21:00`))).toMatchObject({ ok: false, reason: "hours", until: at("2026-12-08T08:00") });
    expect(mayAsk(hist(), { homeId: 1 }, at("2026-12-13T11:00"))).toMatchObject({ ok: false, reason: "hours", until: at("2026-12-14T08:00") });
  });
});

describe("batching: several tenants on one broker's homes are ONE message", () => {
  const ask = (tenantId: string, homeId: number, area: string, over: Partial<QueuedAsk> = {}): QueuedAsk => ({ brokerKey: "b1", homeId, home: { area, rent: 200_000 }, client: { tenantId, budget: 200_000 }, at: at(`${MON}T07:30`), ...over });

  it("three tenants on two homes become one message, naming both houses and all three clients", () => {
    const { batches, held } = planBatches([ask("t1", 1, "Kanombe"), ask("t2", 1, "Kanombe", { client: { tenantId: "t2", budget: 150_000, household: 4 } }), ask("t3", 2, "Remera")], new Map(), at(`${MON}T10:00`));
    expect(held).toEqual([]);
    expect(batches).toHaveLength(1);
    expect(batches[0]!.clients).toHaveLength(3);
    expect(batches[0]!.homeIds).toEqual([1, 2]);
    const text = batchMessage(batches[0]!, { lang: "EN", seed: "a", name: "Eric" });
    expect(text).toMatch(/three clients/i);
    expect(text).toMatch(/Kanombe and Remera/);
    expect(text).toMatch(/free for them/);
    expect(text).not.toMatch(/https?:|K\d{3,}/);
  });

  it("different brokers stay different messages", () => {
    const { batches } = planBatches([ask("t1", 1, "Kanombe"), ask("t2", 5, "Remera", { brokerKey: "b2" })], new Map(), at(`${MON}T10:00`));
    expect(batches.map((b) => b.brokerKey).sort()).toEqual(["b1", "b2"]);
  });

  it("a closed home and an opted-out broker produce nothing, and say why", () => {
    const histories = new Map([["b1", hist({ said: [{ at: at(`${MON}T08:30`), kind: "taken", homeId: 1 }] })], ["b2", hist({ optedOut: true })]]);
    const { batches, held } = planBatches([ask("t1", 1, "Kanombe"), ask("t2", 2, "Remera"), ask("t3", 9, "Nyamirambo", { brokerKey: "b2" })], histories, at(`${MON}T10:00`));
    expect(batches).toHaveLength(1);
    expect(batches[0]!.homeIds).toEqual([2]);
    expect(held.map((h) => h.verdict.ok === false && h.verdict.reason).sort()).toEqual(["closed-home", "opted-out"]);
  });

  it("a one-client ask names the client's need; nothing the client did not say is invented", () => {
    const b = planBatches([ask("t1", 1, "Kanombe", { client: { tenantId: "t1", budget: 200_000, moveIn: "5 Jan", household: 4, what: "a 2-bedroom" } })], new Map(), at(`${MON}T10:00`)).batches[0]!;
    const text = batchMessage(b, { lang: "EN", seed: "b" });
    expect(text).toMatch(/a 2-bedroom, up to 200k, moving 5 Jan, a family of 4/i);
    const bare = planBatches([ask("t1", 1, "Kanombe", { client: { tenantId: "t1" } })], new Map(), at(`${MON}T10:00`)).batches[0]!;
    expect(batchMessage(bare, { lang: "EN", seed: "b" })).not.toMatch(/up to|moving|family|undefined|null/);
    expect(needPhrase({ tenantId: "x", budget: 1_200_000 }, "EN")).toBe("up to 1.2M");
  });

  it("the first message to a broker says who we are and that stop stops us; the later ones do not", () => {
    const b = planBatches([ask("t1", 1, "Kanombe")], new Map(), at(`${MON}T10:00`)).batches[0]!;
    expect(batchMessage(b, { lang: "EN", seed: "a", introduce: true })).toMatch(/I'm from Mkan.*Say stop and I won't write again\./);
    expect(batchMessage(b, { lang: "EN", seed: "a" })).not.toMatch(/Say stop|I'm from Mkan/);
    expect(batchMessage(b, { lang: "FR", seed: "a", introduce: true })).toMatch(/Dites stop/);
    expect(batchMessage(b, { lang: "RW", seed: "a", introduce: true })).toMatch(/stop ntimwongere/);
  });

  it("never the wording they had last time", () => {
    const b = planBatches([ask("t1", 1, "Kanombe")], new Map(), at(`${MON}T10:00`)).batches[0]!;
    const first = batchMessage(b, { lang: "EN", seed: "x" });
    expect(batchMessage(b, { lang: "EN", seed: "x", previous: [first] })).not.toBe(first);
  });
});

describe("words: follow-up, thanks, monthly digest", () => {
  it("the follow-up sounds like one broker to another", () => {
    const t = followUpMessage({ area: "Kanombe" }, { lang: "EN", seed: "a", name: "Eric" });
    expect(t).toMatch(/Kanombe/);
    expect(t.length).toBeLessThan(100);
    expect(followUpMessage({ area: "Kanombe" }, { lang: "FR", seed: "a" })).toMatch(/Kanombe/);
    expect(followUpMessage({ area: "Kanombe" }, { lang: "RW", seed: "a" })).toMatch(/Kanombe/);
  });
  it("thanks when a viewing is booked, briefly", () => {
    for (const lang of ["EN", "FR", "RW"] as const) expect(bookedThanks(lang, "a").length).toBeLessThan(60);
  });
  it("the digest says how many clients their homes brought, at most once a month, inside their hours", () => {
    const now = at("2026-12-10T10:00");
    expect(digestDue(hist(), now, 3)).toBe(true);
    expect(digestDue(hist(), now, 0)).toBe(false);
    expect(digestDue(hist({ lastDigestAt: at("2026-12-01T10:00") }), now, 3)).toBe(false);
    expect(digestDue(hist({ lastDigestAt: at("2026-11-05T10:00") }), now, 3)).toBe(true);
    expect(digestDue(hist(), at("2026-12-10T21:00"), 3)).toBe(false);
    expect(digestDue(hist({ optedOut: true }), now, 3)).toBe(false);
    expect(monthlyDigest("EN", { homes: 2, clients: 3 }, "a")).toMatch(/3 interested clients|3 clients/);
  });
});

// ── a simulated week per broker ────────────────────────────────────────────────────────────────────────────────
//
// Before: the outbox of 12-02..12-08: every tenant's pick is its own message, sent as it is queued (the real outbox then
// held most of them to its own caps and let 92 expire at 18 h; here "before" is what the brokers were meant to be sent).
// After: planBatches + mayAsk, run every hour of the week, 08:00 to 19:00, Monday to Saturday.

interface Scenario {
  name: string;
  /** [day offset from Monday, hour, tenant, home] */
  asks: [number, number, string, number][];
  /** [day, hour, text, home?] the broker's replies */
  replies?: [number, number, string, number?][];
}

const DAYS = 9; // a week of asks, two more days for what the caps and hours held back to drain
const SCENARIOS: Scenario[] = [
  // The broker who got 12 asks: eight tenants over the week on four homes.
  { name: "A: busy broker (12 asks)", asks: [[0, 9, "t1", 1], [0, 9, "t2", 1], [0, 10, "t3", 2], [0, 14, "t4", 3], [1, 9, "t5", 1], [1, 11, "t6", 4], [1, 15, "t7", 2], [2, 9, "t8", 3], [2, 10, "t1", 4], [3, 9, "t2", 2], [4, 9, "t3", 1], [4, 16, "t4", 4]], replies: [[0, 16, "yes free"]] },
  // Three tenants on the same morning, two homes: ONE message.
  { name: "B: three tenants, one morning", asks: [[0, 9, "t1", 1], [0, 9, "t2", 1], [0, 10, "t3", 2]], replies: [[0, 12, "yes both free"]] },
  // Says taken on day 2: never chased, other asks for the same home fold into nothing.
  { name: "C: taken on day 2", asks: [[0, 9, "t1", 1], [1, 10, "t2", 1], [2, 9, "t3", 1], [3, 9, "t4", 1]], replies: [[0, 12, "taken", 1]] },
  // Says stop on day 3: permanent.
  { name: "D: opts out on day 3", asks: [[0, 9, "t1", 1], [1, 9, "t2", 2], [2, 9, "t3", 3], [3, 9, "t4", 4], [4, 9, "t5", 5], [5, 9, "t6", 6]], replies: [[2, 12, "stop sending me messages"]] },
  // Asks on Saturday night and Sunday: nothing goes on Sunday.
  { name: "E: weekend asks", asks: [[5, 20, "t1", 1], [6, 9, "t2", 2], [6, 15, "t3", 3]], replies: [] },
  // Never answers: rests after two.
  { name: "F: silent broker", asks: [[0, 9, "t1", 1], [1, 9, "t2", 2], [2, 9, "t3", 3], [3, 9, "t4", 4], [4, 9, "t5", 5], [5, 9, "t6", 6]], replies: [] },
];

function simulate(sc: Scenario, policy: "before" | "after") {
  const start = at(`${MON}T00:00`).getTime();
  const sentTimes: Date[] = [];
  const h: BrokerHistory = { sent: [], said: [] };
  const queue: QueuedAsk[] = [];
  const pendingReplies = [...(sc.replies ?? [])];
  const lastHome = new Map<number, number>();
  const home = (id: number) => ({ area: `Area${id}`, rent: 150_000 + id * 10_000 });
  for (const [d, hr, t, id] of sc.asks) queue.push({ brokerKey: "b", homeId: id, home: home(id), client: { tenantId: t, budget: 200_000 }, at: new Date(start + d * 86_400_000 + hr * 3_600_000) });
  queue.sort((x, y) => x.at.getTime() - y.at.getTime());
  const waiting: QueuedAsk[] = [];
  const messages: { at: Date; homes: number[]; clients: number }[] = [];
  for (let hour = 0; hour < DAYS * 24; hour++) {
    const now = new Date(start + hour * 3_600_000);
    for (const [d, hr, text, homeId] of [...pendingReplies]) {
      if (start + d * 86_400_000 + hr * 3_600_000 <= now.getTime()) {
        pendingReplies.splice(pendingReplies.indexOf(pendingReplies.find((r) => r[0] === d && r[1] === hr && r[2] === text)!), 1);
        const said = readBrokerSaid(text, now, homeId ?? sc.asks[0]![3]);
        h.said.push({ ...said, text });
        if (policy === "after" && homeId) h.said[h.said.length - 1]!.homeId = homeId;
      }
    }
    while (queue.length && queue[0]!.at <= now) waiting.push(queue.shift()!);
    if (!waiting.length) continue;
    if (policy === "before") {
      // One message per tenant ask, as queued: no hours, no caps, no batching.
      for (const a of waiting.splice(0)) {
        messages.push({ at: now, homes: [a.homeId], clients: 1 });
        h.sent.push({ at: now, kind: "ask", homes: [a.homeId] });
        lastHome.set(a.homeId, hour);
      }
      continue;
    }
    const { batches, held } = planBatches(waiting, new Map([["b", h]]), now);
    const drop = new Set(held.filter((x) => x.verdict.ok === false && ["opted-out", "closed-home", "answered"].includes(x.verdict.reason)).map((x) => x.ask));
    for (const b of batches) {
      messages.push({ at: now, homes: b.homeIds, clients: b.clients.length });
      h.sent.push({ at: now, kind: "ask", homes: b.homeIds });
    }
    const sentHomes = new Set(batches.flatMap((b) => b.homeIds));
    const keep = waiting.filter((a) => !drop.has(a) && !sentHomes.has(a.homeId));
    waiting.length = 0;
    waiting.push(...keep);
    void sentTimes;
  }
  const perDay = new Map<string, number>();
  for (const m of messages) perDay.set(new Date(m.at.getTime() + 2 * 3_600_000).toISOString().slice(0, 10), (perDay.get(new Date(m.at.getTime() + 2 * 3_600_000).toISOString().slice(0, 10)) ?? 0) + 1);
  return { messages, perDay, left: waiting.length };
}

describe("a simulated week per broker: the caps hold", () => {
  const rows = SCENARIOS.map((sc) => ({ sc, before: simulate(sc, "before"), after: simulate(sc, "after") }));

  it("never more than 2 messages a day, never outside 08:00-19:00 Mon-Sat, never on a Sunday", () => {
    for (const { sc, after } of rows) {
      for (const [day, n] of after.perDay) expect(n, `${sc.name} ${day}`).toBeLessThanOrEqual(2);
      for (const m of after.messages) {
        expect(m.at.getTime() >= at(`${MON}T08:00`).getTime(), sc.name).toBe(true);
        const sunday = new Date(m.at.getTime() + 2 * 3_600_000).getUTCDay() === 0;
        expect(sunday, `${sc.name} sent on a Sunday`).toBe(false);
        expect(inBrokerHours(m.at), `${sc.name} at ${m.at.toISOString()}`).toBe(true);
      }
    }
  });

  it("A: twelve asks to a busy broker become a handful of messages, never more than two a day", () => {
    const a = rows[0]!;
    expect(a.before.messages).toHaveLength(12);
    expect(a.after.messages.length).toBeLessThanOrEqual(5);
    expect(a.after.messages.reduce((n, m) => n + m.clients, 0)).toBeGreaterThanOrEqual(3);
  });

  it("B: three tenants, one morning, ONE message", () => {
    const b = rows[1]!;
    expect(b.before.messages).toHaveLength(3);
    expect(b.after.messages).toHaveLength(1);
    expect(b.after.messages[0]).toMatchObject({ homes: [1, 2], clients: 3 });
  });

  it("C: after 'taken' on a home, no later ask about it goes out", () => {
    const c = rows[2]!;
    expect(c.after.messages.length).toBe(1);
    expect(c.after.messages.every((m) => m.at < at("2026-12-07T12:00") || !m.homes.includes(1))).toBe(true);
  });

  it("D: after 'stop' on day 3 nothing more is ever sent", () => {
    const d = rows[3]!;
    const stopAt = at("2026-12-09T12:00");
    expect(d.after.messages.filter((m) => m.at > stopAt)).toEqual([]);
    expect(d.before.messages.filter((m) => m.at > stopAt).length).toBeGreaterThan(0);
  });

  it("E: a quiet Sunday: nothing goes on Sunday, Saturday night's ask waits for Monday", () => {
    const e = rows[4]!;
    expect(e.after.messages.length).toBeGreaterThan(0);
    for (const m of e.after.messages) expect(m.at.getTime()).toBeGreaterThan(at("2026-12-13T23:59").getTime() - 1);
    expect(e.before.messages.some((m) => new Date(m.at.getTime() + 2 * 3_600_000).getUTCDay() === 0)).toBe(true);
  });

  it("F: a silent broker is asked twice, then rests", () => {
    const f = rows[5]!;
    expect(f.before.messages).toHaveLength(6);
    const during = f.after.messages.filter((m) => m.at < at("2026-12-15T00:00"));
    expect(during).toHaveLength(2); // two unanswered asks: the rest begins
    // What waited goes in ONE message once the rest is over, never one per tenant.
    expect(f.after.messages.length).toBeLessThanOrEqual(3);
  });

  it("writes the before / after counts for the report", () => {
    const out = rows.map(({ sc, before, after }) => ({ broker: sc.name, asks: sc.asks.length, before: before.messages.length, after: after.messages.length, maxPerDayBefore: Math.max(0, ...before.perDay.values()), maxPerDayAfter: Math.max(0, ...after.perDay.values()) }));
    const total = out.reduce((n, r) => ({ asks: n.asks + r.asks, before: n.before + r.before, after: n.after + r.after }), { asks: 0, before: 0, after: 0 });
    expect(total.after).toBeLessThan(total.before);
    if (process.env.BROKER_SIM_OUT) writeFileSync(process.env.BROKER_SIM_OUT, JSON.stringify({ rows: out, total }, null, 2));
  });
});
