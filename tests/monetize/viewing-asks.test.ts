import { describe, expect, it } from "vitest";

import { buildAskBoard, type AskChat, type AskHome, type AskSignal, type LineSend } from "@/lib/monetize/viewing-asks-pure";

const NOW = new Date("2026-11-20T10:00:00Z");
const chat = (over: Partial<AskChat> = {}): AskChat => ({ person: "250700000012", real: true, phone: "+250700000012", lang: "en", stopped: false, ...over });
const sig = (over: Partial<AskSignal>): AskSignal => ({ source: "pick", taskId: "a", listingId: 6619, heardAt: "2026-11-19T10:00:00Z", time: "2026-11-21T08:00:00Z", by: "tenant", ...over });
const home = (over: Partial<AskHome>): AskHome => ({ taskId: "a", listingId: 6619, broker: null, booked: false, ...over });
const chats = (o: Record<string, AskChat>) => new Map(Object.entries(o));

describe("the viewing asks on /monetize", () => {
  it("makes one row of one tenant and home across chats: the newest time wins, the wait counts from the first", () => {
    const { open } = buildAskBoard(
      [sig({ heardAt: "2026-11-17T09:00:00Z", time: "2026-11-21T07:00:00Z" }), sig({ taskId: "b", heardAt: "2026-11-19T09:00:00Z", time: "2026-11-22T08:00:00Z" })],
      chats({ a: chat(), b: chat() }),
      [],
      NOW,
    );
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ time: "2026-11-22T08:00:00Z", taskId: "b", merged: 2, chats: 2, days: 3, next: "freeCheck" });
  });

  it("shows different tenants of one home apart", () => {
    const { open } = buildAskBoard([sig({}), sig({ taskId: "b" })], chats({ a: chat(), b: chat({ person: "250700000013" }) }), [], NOW);
    expect(open).toHaveLength(2);
  });

  it("keeps the tenant's named time over a later offer, unless the broker countered", () => {
    const offer = sig({ source: "tenant-ask", heardAt: "2026-11-19T12:00:00Z", time: "2026-11-23T08:00:00Z", by: "offer" });
    expect(buildAskBoard([sig({}), offer], chats({ a: chat() }), [], NOW).open[0]!.time).toBe("2026-11-21T08:00:00Z");
    expect(buildAskBoard([sig({}), { ...offer, withTenant: true }], chats({ a: chat() }), [], NOW).open[0]).toMatchObject({ time: "2026-11-23T08:00:00Z", next: "tenantAnswer" });
  });

  it("marks a passed time and drafts the ask for a new one, never for a STOP, a taken home or a booked one", () => {
    const past = sig({ time: "2026-11-19T08:00:00Z" });
    const row = buildAskBoard([past], chats({ a: chat() }), [], NOW).open[0]!;
    expect(row).toMatchObject({ passed: true, next: "newTime" });
    expect(row.followUp).toContain("K6619");
    expect(buildAskBoard([past], chats({ a: chat({ stopped: true }) }), [], NOW).open[0]!.followUp).toBeNull();
    expect(buildAskBoard([past], chats({ a: chat() }), [home({ broker: "RENTED" })], NOW).open[0]).toMatchObject({ next: "homeTaken", followUp: expect.stringContaining("K6619 has been taken") });
    expect(buildAskBoard([past], chats({ a: chat() }), [home({ booked: true })], NOW).open).toHaveLength(0);
  });

  it("drafts a message wherever the move is the tenant's, in their language, and none while a broker owes the answer", () => {
    const row = (s: Partial<AskSignal>, h: Partial<AskHome> = {}, c: Partial<AskChat> = {}) => buildAskBoard([sig(s)], chats({ a: chat(c) }), [home(h)], NOW).open[0]!;
    const noTime = { source: "broker-yes" as const, time: null, by: undefined };
    expect(row(noTime, { broker: "AVAILABLE" }).followUp).toContain("Do you still want to see K6619?");
    expect(row(noTime, { broker: "AVAILABLE" }, { lang: "rw" }).followUp).toContain("Uracyashaka gusura K6619");
    expect(row({}, { broker: "RENTED" }, { lang: "ar" }).followUp).toContain("K6619 لم يعد متاحاً");
    expect(row(noTime, { broker: "AVAILABLE" }, { stopped: true }).followUp).toBeNull();
    expect(row(noTime, { broker: "AVAILABLE" }, { phone: null }).followUp).toBeNull();
    for (const broker of ["AVAILABLE", "NO_REPLY", "PENDING"] as const) expect(row({}, { broker }).followUp).toBeNull();
  });

  it("names the next step from the broker's side", () => {
    const next = (s: Partial<AskSignal>, h: Partial<AskHome> = {}) => buildAskBoard([sig(s)], chats({ a: chat() }), [home(h)], NOW).open[0]!.next;
    expect(next({}, { broker: "NO_REPLY" })).toBe("brokerSilent");
    expect(next({}, { broker: "AVAILABLE" })).toBe("brokerTime");
    expect(next({ source: "decision" })).toBe("yourYes");
    expect(next({ source: "broker-yes", time: null, by: undefined }, { broker: "AVAILABLE" })).toBe("pickTime");
  });

  it("never calls a time the line only offered 'passed': the tenant still owes one", () => {
    const offered = sig({ source: "tenant-ask", time: "2026-11-19T08:00:00Z", by: "offer" });
    const row = buildAskBoard([offered], chats({ a: chat() }), [home({ broker: "AVAILABLE" })], NOW).open[0]!;
    expect(row).toMatchObject({ next: "pickTime", stop: "tenantSilent" });
    expect(row.followUp).toContain("Do you still want to see K6619?");
  });

  it("names where each yes stopped", () => {
    const stop = (s: Partial<AskSignal>, h: Partial<AskHome> = {}, sends: LineSend[] = []) => buildAskBoard([sig(s)], chats({ a: chat() }), [home(h)], NOW, sends).open[0]!.stop;
    const send = (over: Partial<LineSend>): LineSend => ({ listingId: 6619, to: null, at: "2026-11-19T10:00:00Z", sent: false, ...over });
    const noTime = { source: "broker-yes" as const, time: null, by: undefined };
    expect(stop(noTime, { broker: "AVAILABLE" })).toBe("noTime");
    expect(stop(noTime, { broker: "AVAILABLE" }, [send({ to: "250700000012" })])).toBe("held");
    // A skipped sheet about another home says nothing about this one.
    expect(stop(noTime, { broker: "AVAILABLE" }, [send({ to: "250700000012", listingId: 6668 })])).toBe("noTime");
    expect(stop({}, { broker: "AVAILABLE" })).toBe("brokerUnconfirmed");
    expect(stop({}, { broker: "AVAILABLE" }, [send({})])).toBe("held");
    expect(stop({}, { broker: "AVAILABLE" }, [send({}), send({ at: "2026-11-19T12:00:00Z", sent: true })])).toBe("brokerUnconfirmed");
    expect(stop({ time: "2026-11-19T08:00:00Z" }, { broker: "AVAILABLE" })).toBe("timePassed");
    expect(stop({ source: "decision" })).toBe("undecided");
    expect(stop({}, { broker: "RENTED" })).toBe("homeTaken");
  });

  it("counts team chats and deleted chats apart, so only real tenants are decided", () => {
    const board = buildAskBoard(
      [sig({ taskId: "t" }), sig({ taskId: "x" }), sig({ taskId: "y" }), sig({ taskId: "z", listingId: 6668 })],
      chats({ t: chat({ real: false }) }),
      [],
      NOW,
    );
    expect(board.open).toHaveLength(0);
    expect(board.notReal).toEqual([
      { why: "team", asks: 1, homes: ["K6619"] },
      { why: "gone", asks: 3, homes: ["K6619 ×2", "K6668"] },
    ]);
  });

  it("puts coming times first, soonest on top, then the longest waits", () => {
    const person = (n: number) => chat({ person: String(n) });
    const { open } = buildAskBoard(
      [
        sig({ taskId: "late", time: "2026-11-24T08:00:00Z" }),
        sig({ taskId: "newer", time: "2026-11-19T08:00:00Z", heardAt: "2026-11-18T10:00:00Z" }),
        sig({ taskId: "soon", time: "2026-11-21T08:00:00Z" }),
        sig({ taskId: "older", time: "2026-11-17T08:00:00Z", heardAt: "2026-11-15T10:00:00Z" }),
      ],
      chats({ late: person(1), newer: person(2), soon: person(3), older: person(4) }),
      [],
      NOW,
    );
    expect(open.map((r) => r.taskId)).toEqual(["soon", "late", "older", "newer"]);
  });
});
