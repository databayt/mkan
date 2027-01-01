/**
 * The wiring behind harm-2026-12.test.ts (databayt/mkan#150): a shared location is kept as the place and never read as a
 * "1 = yes", the same words go to a person once a day, and a lost tenant's message is answered before anything reads a time in it.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({
  note: vi.fn(async () => 7266 as number | null),
  viewing: vi.fn(async (): Promise<unknown> => null),
  lost: vi.fn(async (): Promise<unknown> => ({ reply: "Call the broker", taskId: null, listingId: 7 })),
  rows: [] as { id: string; to: string; body: string }[],
  createMany: vi.fn<(q: { data: { body: string }[] }) => Promise<{ count: number }>>(async () => ({ count: 1 })),
  update: vi.fn<(q: unknown) => Promise<unknown>>(async () => ({})),
}));

describe("a broker's location", () => {
  beforeEach(() => {
    vi.resetModules();
    h.note.mockClear();
    h.viewing.mockClear();
  });
  const load = async () => {
    vi.doMock("@/lib/db", () => ({
      db: {
        broker: { findUnique: async () => ({ replyMinutes: null, preferredLanguage: "EN" }), update: async () => ({}), updateMany: async () => ({}) },
        outboundMessage: { findFirst: async () => null, count: async () => 0, create: async () => ({ id: "o1" }), findMany: async () => [] },
        brokerRequest: { findMany: async () => [] },
      },
    }));
    vi.doMock("@/components/agent/broker", () => ({ appendTaskEvent: async () => {}, applyAnswer: async () => {}, brokerAnswers: async () => new Map() }));
    vi.doMock("@/components/agent/broker-home", () => ({ createBrokerHome: vi.fn(), keepOtherHome: vi.fn() }));
    vi.doMock("@/components/agent/deal-intro", () => ({ answerTerms: async () => null, introBrokerUpdate: async () => null, introReplyFor: async () => null }));
    vi.doMock("@/components/agent/viewing-loop", () => ({ brokerViewingReply: h.viewing, noteMeetingPlace: h.note }));
    vi.doMock("@/components/agent/wa-state", () => ({ readState: async (_k: string, d: unknown) => d, writeState: async () => {} }));
    vi.doMock("@/components/agent/broker-read", () => ({ readBrokerMessage: async () => null }));
    return (await import("@/components/agent/broker-inbox")).handleBrokerReply;
  };
  const base = { brokerId: "b1", phone: "250720000011", photoUrls: [], at: new Date() };

  it("is kept as the place, and no reader takes it for a yes", async () => {
    const a = await (await load())({ ...base, text: "https://maps.google.com/?q=-1.975214,30.075386 (Blue gate)" });
    expect(h.note).toHaveBeenCalledTimes(1);
    expect(h.viewing).not.toHaveBeenCalled();
    expect(a).toMatchObject({ kind: "viewing", listingId: 7266, outcome: "place" });
  });
  it("with words beside it: both are read", async () => {
    await (await load())({ ...base, text: "Tomorrow is fine https://maps.app.goo.gl/Ab3k19" });
    expect(h.note).toHaveBeenCalledWith("b1", expect.stringContaining("maps.app.goo.gl"), base.at);
    expect(h.viewing).toHaveBeenCalledWith("250720000011", "Tomorrow is fine", base.at, expect.anything());
  });
});

describe("the same words to the same person", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("MKAN_WA_OUTBOX", "1");
    h.createMany.mockClear();
    h.update.mockClear();
  });
  const load = async () => {
    vi.doMock("@/lib/db", () => ({ db: { outboundMessage: { createMany: h.createMany, findMany: async () => h.rows, update: h.update } } }));
    vi.doMock("@/components/agent/wa-outbox", () => ({ kickOutbox: vi.fn() }));
    return (await import("@/components/agent/whatsapp")).sendMessages;
  };
  const m = (body: string, extra = {}) => ({ kind: "TENANT_ALERT" as const, to: "+250720000019", body, label: "x", ...extra });

  it("go once a day; anything new still goes", async () => {
    h.rows = [{ id: "o1", to: "+250720000019", body: "Viewing booked" }];
    const send = await load();
    expect(await send([m("Viewing booked")], "t")).toBe("queued");
    expect(h.createMany).not.toHaveBeenCalled();
    await send([m("Viewing booked"), m("The place is near Simba")], "t");
    expect(h.createMany.mock.calls[0]![0].data.map((d) => d.body)).toEqual(["The place is near Simba"]);
  });
  it("a question left out hands its requests to the one already sent", async () => {
    h.rows = [{ id: "o1", to: "+250720000019", body: "Still free?" }];
    await (await load())([m("Still free?", { brokerRequestIds: ["r2"] })], "t");
    expect(h.update).toHaveBeenCalledWith({ where: { id: "o1" }, data: { brokerRequestIds: { push: ["r2"] } } });
  });
});

describe("a home taken after a viewing was booked", () => {
  it("cancels the viewing and its reminder, and tells that tenant however old the chat is", async () => {
    vi.resetModules();
    const visit = vi.fn<(q: unknown) => Promise<unknown>>(async () => ({}));
    const deal = vi.fn<(q: unknown) => Promise<unknown>>(async () => ({ count: 1 }));
    const queued = vi.fn<(q: unknown) => Promise<unknown>>(async () => ({ count: 1 }));
    const tasks = vi.fn<(q: { where: { OR: unknown[] } }) => Promise<never[]>>(async () => []);
    vi.doMock("@/lib/db", () => ({
      db: {
        brokerRequest: { updateMany: async () => ({ count: 1 }), findMany: async () => [], findFirst: async () => null },
        agentTask: { findMany: tasks, update: async () => ({}) },
        listing: { update: async () => ({}), updateMany: async () => ({ count: 1 }) },
        listingVisit: { findMany: async () => [{ id: 39, taskId: "t-old" }], update: visit },
        deal: { updateMany: deal },
        outboundMessage: { updateMany: queued },
      },
    }));
    vi.doUnmock("@/components/agent/broker");
    const { applyAnswer } = await import("@/components/agent/broker");
    await applyAnswer(7409, "RENTED", "+250720000011", "typed");
    expect(visit).toHaveBeenCalledWith({ where: { id: 39 }, data: { outcome: "Cancelled" } });
    expect(deal).toHaveBeenCalledWith(expect.objectContaining({ where: { visitId: 39, status: "VIEWING_BOOKED" } }));
    expect(queued).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: "QUEUED", OR: ["tenant-reminder-", "auto-viewing-remind-"].map((p) => ({ label: { startsWith: p, endsWith: ":v39" } })) }) }));
    expect(tasks.mock.calls[0]![0].where.OR).toContainEqual({ id: { in: ["t-old"] } });
  });
});

describe("a lost tenant, through the line's own entry", () => {
  it.each(["I can't find the house", "We are walking and not reaching since 3 pm"])("'%s' is answered with the broker, not read as a time", async (text) => {
    vi.resetModules();
    h.lost.mockClear();
    vi.doMock("@/lib/db", () => ({
      db: {
        agentProfile: { findUnique: async () => ({ id: "p1", userId: null, memory: {}, lastSearchAt: null, waPhone: "+250720000019", firstSource: "x" }) },
        agentTask: { findMany: async () => [] },
        agentEvent: { findFirst: async () => null },
        waState: { findUnique: async () => null, upsert: async () => ({}) },
        $queryRaw: async () => [{ turns: 0 }],
      },
    }));
    vi.doMock("@/lib/auth", () => ({ auth: async () => null }));
    vi.doMock("@/components/agent/personal", () => ({ isPersonal: async () => false }));
    const propose = vi.fn();
    vi.doMock("@/components/agent/deal", () => ({ lostAnswer: h.lost, proposeViewing: propose, readViewingAsk: async () => null, afterViewingFor: async () => null, tookItFor: async () => null }));
    vi.doMock("@/components/agent/deal-intro", () => ({ introFollowUpFor: async () => null }));
    const { handleTenantWhatsApp } = await import("@/components/agent/whatsapp-chat");
    const r = await handleTenantWhatsApp({ phone: "250720000019", text, msgId: "m1" });
    expect(h.lost).toHaveBeenCalledTimes(1);
    expect(r.reply).toBe("Call the broker");
    expect(propose).not.toHaveBeenCalled();
  });
});

describe("free mode asks a broker for nothing", () => {
  it("the booking's message has no share, in any language", async () => {
    const m = await import("@/components/agent/viewing-loop-pure");
    for (const lang of ["EN", "FR", "RW"]) {
      const body = m.viewingBookedFreeBrokerMessage({ en: "Fri 18 Dec, 10:00", rw: "Ku wa gatanu", fr: "ven. 18 déc.", lang, tenant: "+250788000001", tenantName: null, spot: null });
      expect(body).not.toMatch(/\d+ ?%|commission|komisiyo\b/i);
    }
  });
  it("the share line is written only after the free-mode return", async () => {
    const src = (await import("node:fs")).readFileSync("src/components/agent/viewing-loop.ts", "utf8");
    const fn = src.slice(src.indexOf("async function afterBooked"));
    expect(fn.indexOf("if (free) return")).toBeGreaterThan(0);
    expect(fn.indexOf("if (free) return")).toBeLessThan(fn.indexOf("viewingShareAskLine("));
  });
});
