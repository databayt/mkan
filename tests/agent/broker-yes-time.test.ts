/**
 * A broker's yes that carries a time books the viewing (2026-11-29), and a broker's offer to a brief reaches the
 * tenant as the broker's word. The database, the model and the viewing loop are stubbed; the decision is pinned.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const NOW = new Date();
const sent = new Date(NOW.getTime() - 3_600_000);

const h = vi.hoisted(() => ({
  db: {
    broker: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    outboundMessage: { findFirst: vi.fn(), count: vi.fn(), create: vi.fn() },
    brokerRequest: { findMany: vi.fn(), updateMany: vi.fn() },
    agentTask: { findUnique: vi.fn() },
    listing: { findUnique: vi.fn() },
  },
  read: vi.fn(),
  applyAnswer: vi.fn(),
  appendTaskEvent: vi.fn(),
  hook: vi.fn(),
  createHome: vi.fn(),
  send: vi.fn(),
  created: [] as { label: string; body: string }[],
}));

vi.mock("@/lib/db", () => ({ db: h.db }));
vi.mock("../../../scripts/crm/public-links", () => ({ publicAppUrl: () => "https://www.mkan.sd" }));
vi.mock("@/components/agent/broker", () => ({ appendTaskEvent: h.appendTaskEvent, applyAnswer: h.applyAnswer, brokerAnswers: async () => new Map() }));
vi.mock("@/components/agent/broker-home", () => ({ createBrokerHome: h.createHome, keepOtherHome: vi.fn() }));
vi.mock("@/components/agent/deal-intro", () => ({ answerTerms: async () => null, introBrokerUpdate: async () => null, introReplyFor: async () => null }));
vi.mock("@/components/agent/viewing-loop", () => ({ brokerViewingReply: async () => null, noteMeetingPlace: async () => null, settleViewingTime: h.hook }));
vi.mock("@/components/agent/wa-state", () => ({ readState: async (_k: string, d: unknown) => d, writeState: async () => {} }));
vi.mock("@/components/agent/broker-read", () => ({ readBrokerMessage: h.read }));
vi.mock("@/components/agent/whatsapp", () => ({ sendMessages: h.send }));

import { handleBrokerReply } from "@/components/agent/broker-inbox";

const ASK_BODY = "Hi there, Mkan here. A tenant likes this one:\nhttps://www.mkan.sd/en/k/K6603\nIs it still free? Could we come Mon 23 Nov, 09:00 or Tue 24 Nov, 09:00? (Or just reply 1 = free, 2 = taken.)";
const reply = (text: string, extra: Record<string, unknown> = {}) => handleBrokerReply({ brokerId: "b1", phone: "250788111222", text, photoUrls: [], at: NOW, ...extra });

beforeEach(() => {
  vi.clearAllMocks();
  h.created.length = 0;
  const d = h.db;
  d.broker.findUnique.mockResolvedValue({ replyMinutes: null, preferredLanguage: "EN" });
  d.broker.update.mockResolvedValue({});
  d.broker.updateMany.mockResolvedValue({ count: 1 });
  d.outboundMessage.count.mockResolvedValue(0);
  d.outboundMessage.create.mockImplementation(async ({ data }: { data: { label: string; body: string } }) => {
    h.created.push({ label: data.label, body: data.body });
    return { id: `o${h.created.length}` };
  });
  d.brokerRequest.updateMany.mockResolvedValue({ count: 1 });
  d.agentTask.findUnique.mockResolvedValue({ messages: [{ role: "user", text: "1 bed Kimironko 150k", at: "x" }] });
  d.listing.findUnique.mockResolvedValue({ bedrooms: 1, priceMonth: 140000, location: { neighbourhood: "Kimironko", address: "Kimironko" } });
  h.hook.mockResolvedValue(undefined);
  h.read.mockResolvedValue(null);
  h.send.mockResolvedValue("queued");
});

describe("a broker's yes with a time books the viewing", () => {
  beforeEach(() => {
    h.db.outboundMessage.findFirst.mockImplementation(async (q: { where?: { kind?: string } }) =>
      q?.where?.kind === "BROKER_ASK" ? null : { id: "ask1", kind: "BROKER_REQUEST", to: "+250788111222", sentAt: sent, brokerRequestIds: ["r1"], body: ASK_BODY },
    );
    h.db.brokerRequest.findMany.mockResolvedValue([{ listingId: 6603, status: "PENDING", need: { requirements: { maxPrice: 150000, stay: "long" } }, taskId: "t1" }]);
  });

  it("rules only (Claude returns nothing): 'yes tomorrow 10am' calls settleViewingTime by the broker with that slot, and its reply is the answer", async () => {
    h.hook.mockResolvedValue({ outcome: "booked", listingId: 6603, reply: "Booked for tomorrow 10:00. Osman from Mkan will meet you there." });
    const a = await reply("Yes, available. Tomorrow 10am works");
    expect(h.applyAnswer).toHaveBeenCalledWith(6603, "AVAILABLE", "250788111222", "typed");
    expect(h.hook).toHaveBeenCalledTimes(1);
    expect(h.hook).toHaveBeenCalledWith(expect.objectContaining({ by: "broker", phone: "250788111222", listingId: 6603, slot: expect.any(Date) }));
    const slot = h.hook.mock.calls[0]![0].slot as Date;
    expect(slot.getTime()).toBeGreaterThan(NOW.getTime());
    expect(a).toMatchObject({ kind: "availability", answer: "AVAILABLE", time: slot });
    expect(h.created.some((c) => /Booked for tomorrow/.test(c.body))).toBe(true);
  });

  it("a plain yes names no time, so nothing is booked", async () => {
    await reply("Yes");
    expect(h.hook).not.toHaveBeenCalled();
  });

  it("the loop failing never loses the yes: it is recorded and the broker still gets a short confirm", async () => {
    h.hook.mockRejectedValue(new Error("boom"));
    const a = await reply("Yes, tomorrow 10am");
    expect(h.applyAnswer).toHaveBeenCalledWith(6603, "AVAILABLE", "250788111222", "typed");
    expect(a).toMatchObject({ kind: "availability", answer: "AVAILABLE" });
    expect(h.created.length).toBeGreaterThan(0);
  });
});

describe("a broker's offer to a brief", () => {
  const briefAsk = {
    id: "brief1",
    label: "brief:Eric",
    tenantRequestId: "req1",
    broker: { id: "b1", name: "Eric", userId: "u1", phones: ["+250788111222"], visitFee: null },
    tenantRequest: { id: "req1", taskId: "t1", requirements: { stay: "long", neighbourhood: "Kimironko", bedrooms: 1 }, locale: "en", phone: "250788000111", matchedListingIds: [], status: "OPEN", expiresAt: new Date(NOW.getTime() + 86_400_000) },
  };
  beforeEach(() => {
    h.db.outboundMessage.findFirst.mockImplementation(async (q: { where?: { kind?: string } }) =>
      q?.where?.kind === "BROKER_ASK" ? briefAsk : { id: "brief1", kind: "BROKER_ASK", to: "+250788111222", sentAt: sent, brokerRequestIds: [], body: "brief" },
    );
    h.createHome.mockResolvedValue({ ok: true, listingId: 9001, matched: true });
  });

  it("'I have one in Gikondo 2 bed 200k': kept as a lead, counted, and the tenant is told it is the broker's word", async () => {
    const a = await reply("I have one in Gikondo 2 bed 200k");
    expect(a).toMatchObject({ kind: "home", listingId: 9001 });
    // the standard match alert is silenced: the tenant hears one line, the labelled one
    expect(h.createHome).toHaveBeenCalledWith(briefAsk, expect.objectContaining({ priceMonth: 200_000 }), { quiet: true });
    expect(h.appendTaskEvent).toHaveBeenCalledWith("t1", "broker_replied", "done", expect.objectContaining({ brief: true, briefId: "req1", brokerId: "b1", offered: expect.objectContaining({ priceMonth: 200_000 }) }));
    expect(h.send).toHaveBeenCalledTimes(1);
    const [msgs] = h.send.mock.calls[0]!;
    expect(msgs[0]).toMatchObject({ kind: "TENANT_ALERT", to: "250788000111", label: "brief-offer:b1" });
    expect(msgs[0].body).toMatch(/broker's word, not checked by Mkan/);
  });

  it("the same broker offering again tells the tenant nothing more", async () => {
    h.db.outboundMessage.count.mockResolvedValue(1);
    await reply("I have one in Gikondo 2 bed 200k");
    expect(h.send).not.toHaveBeenCalled();
    expect(h.appendTaskEvent).not.toHaveBeenCalled();
  });

  it("a link with no rent is counted as an offer and put to the tenant, without making a listing", async () => {
    const a = await reply("see https://vm.tiktok.com/abc this one is free");
    expect(h.createHome).not.toHaveBeenCalled();
    expect(h.appendTaskEvent).toHaveBeenCalledWith("t1", "broker_replied", "done", expect.objectContaining({ brief: true, offered: expect.objectContaining({ link: "https://vm.tiktok.com/abc" }) }));
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(a.kind).not.toBe("home");
  });

  it("an ordinary demand ask (not a brief) keeps the old behaviour: the match alert, no offer line", async () => {
    h.db.outboundMessage.findFirst.mockImplementation(async (q: { where?: { kind?: string } }) =>
      q?.where?.kind === "BROKER_ASK" ? { ...briefAsk, label: "Eric" } : { id: "x", kind: "BROKER_ASK", to: "+250788111222", sentAt: sent, brokerRequestIds: [], body: "ask" },
    );
    await reply("I have one in Gikondo 2 bed 200k");
    expect(h.createHome).toHaveBeenCalledWith(expect.anything(), expect.anything(), { quiet: false });
    expect(h.send).not.toHaveBeenCalled();
  });
});
