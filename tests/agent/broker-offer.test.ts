/**
 * A broker's offer of another home is captured on EVERY reply (2026-11-29). The real WhatsApp cases (numbers masked):
 * "Not available — But we have another choice at KABEZA 2bedrooms for 350k" and "This one is taken … I have 1
 * bedroom seating room price 200k, Kicukiro Kagarama Niboyi" used to get "Thanks for letting us know". Now each is a
 * lead, offered at once to the open tenant whose brief it fits, and answered with two viewing times. The database, the
 * model and the viewing loop are stubbed; what is pinned is the decision.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const NOW = new Date("2026-11-29T10:00:00Z");
const sent = new Date(NOW.getTime() - 3_600_000);
const SLOTS = [new Date("2026-12-03T14:00:00Z"), new Date("2026-12-05T08:00:00Z")];

const h = vi.hoisted(() => ({
  db: {
    broker: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    outboundMessage: { findFirst: vi.fn(), count: vi.fn(), create: vi.fn() },
    brokerRequest: { findMany: vi.fn(), updateMany: vi.fn() },
    agentTask: { findUnique: vi.fn() },
    listing: { findUnique: vi.fn(), updateMany: vi.fn() },
    tenantRequest: { findMany: vi.fn() },
  },
  read: vi.fn(),
  applyAnswer: vi.fn(),
  appendTaskEvent: vi.fn(),
  keepOtherHome: vi.fn(),
  matchRequest: vi.fn(),
  send: vi.fn(),
  created: [] as { label: string; body: string }[],
}));

vi.mock("@/lib/db", () => ({ db: h.db }));
vi.mock("../../../scripts/crm/public-links", () => ({ publicAppUrl: () => "https://www.mkan.sd" }));
vi.mock("@/components/agent/broker", () => ({ appendTaskEvent: h.appendTaskEvent, applyAnswer: h.applyAnswer, brokerAnswers: async () => new Map() }));
vi.mock("@/components/agent/broker-home", () => ({ createBrokerHome: vi.fn(), keepOtherHome: h.keepOtherHome }));
vi.mock("@/components/agent/demand", () => ({ matchRequest: h.matchRequest }));
vi.mock("@/components/agent/deal-intro", () => ({ answerTerms: async () => null, introBrokerUpdate: async () => null, introReplyFor: async () => null }));
vi.mock("@/components/agent/viewing-loop", () => ({ brokerViewingReply: async () => null, noteMeetingPlace: async () => null, settleViewingTime: vi.fn(), offerSlots: async () => SLOTS }));
vi.mock("@/components/agent/wa-state", () => ({ readState: async (_k: string, d: unknown) => d, writeState: async () => {} }));
vi.mock("@/components/agent/broker-read", () => ({ readBrokerMessage: h.read }));
vi.mock("@/components/agent/whatsapp", () => ({ sendMessages: h.send }));

import { handleBrokerReply } from "@/components/agent/broker-inbox";
import { offerAckMessage, readLooseOffer } from "@/components/agent/offer-capture-pure";

const ASK_BODY = "Hi there, Mkan here. A tenant likes this one:\nhttps://www.mkan.sd/en/k/K6603\nIs it still free? Could we come Mon 23 Nov, 09:00 or Tue 24 Nov, 09:00? (Or just reply 1 = free, 2 = taken.)";
const tenantReq = { id: "req9", taskId: "t9", requirements: { stay: "long", neighbourhood: "Kabeza", bedrooms: 2, maxPrice: 400_000 }, locale: "en", phone: "250788000999", matchedListingIds: [] as number[] };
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
  d.brokerRequest.findMany.mockResolvedValue([{ listingId: 6603, status: "PENDING", need: { requirements: { maxPrice: 400000, stay: "long" } }, taskId: "t1" }]);
  d.brokerRequest.updateMany.mockResolvedValue({ count: 1 });
  d.agentTask.findUnique.mockResolvedValue({ messages: [{ role: "user", text: "2 bedroom Kabeza 350k", at: "x" }] });
  d.listing.findUnique.mockResolvedValue({ bedrooms: 2, priceMonth: 300000, location: { neighbourhood: "Kabeza", address: "Kabeza" }, createdAt: NOW });
  d.listing.updateMany.mockResolvedValue({ count: 1 });
  d.tenantRequest.findMany.mockResolvedValue([tenantReq]);
  h.keepOtherHome.mockResolvedValue({ ok: true, listingId: 9001, created: true });
  h.matchRequest.mockResolvedValue([9001]);
  h.read.mockResolvedValue(null);
  h.send.mockResolvedValue("queued");
});

/** The broker was last asked "is this available?" about K6603. */
const liveAvailabilityAsk = () =>
  h.db.outboundMessage.findFirst.mockImplementation(async (q: { where?: { kind?: string } }) =>
    q?.where?.kind === "BROKER_ASK" ? null : { id: "ask1", kind: "BROKER_REQUEST", to: "+250788111222", sentAt: sent, brokerRequestIds: ["r1"], body: ASK_BODY },
  );
/** Nothing live: the last ask is past answering, or there never was one. */
const noAsk = () => h.db.outboundMessage.findFirst.mockResolvedValue(null);

describe("'Taken, but I have another': the offer is a lead, offered to the tenant it fits, answered with slots", () => {
  it("'Not available — But we have another choice at KABEZA 2bedrooms for 350k'", async () => {
    liveAvailabilityAsk();
    const a = await reply("Not available — But we have another choice at KABEZA 2bedrooms for 350k");
    expect(h.applyAnswer).toHaveBeenCalledWith(6603, "RENTED", "250788111222", "typed");
    expect(h.keepOtherHome).toHaveBeenCalledWith("b1", expect.objectContaining({ area: "Kabeza", bedrooms: 2, rent: 350_000 }));
    // offered at once to the open tenant whose brief it fits, as the broker's word
    expect(h.matchRequest).toHaveBeenCalledWith(expect.objectContaining({ id: "req9" }), expect.any(Date), { quiet: true });
    const [msgs] = h.send.mock.calls[0]!;
    expect(msgs[0]).toMatchObject({ kind: "TENANT_ALERT", to: "250788000999", label: "offer:9001", tenantRequestId: "req9" });
    expect(msgs[0].body).toMatch(/broker's word, not checked by Mkan/);
    // and the broker hears "we have a tenant" with two times, never "thanks for letting us know"
    expect(a).toMatchObject({ kind: "availability", answer: "RENTED", otherHome: { listingId: 9001 } });
    const said = h.created[0]!.body;
    expect(said).toMatch(/we have a tenant for that|a tenant is looking for exactly that/i);
    expect(said).toMatch(/Can we come .+ or .+\?/);
    expect(said).not.toMatch(/letting us know/i);
  });

  it("'This one is taken … I have 1 bedroom seating room price 200k, Kicukiro Kagarama Niboyi'", async () => {
    liveAvailabilityAsk();
    h.matchRequest.mockResolvedValue([]); // no open tenant fits this one
    const a = await reply("This one is taken. I have 1 bedroom seating room price 200k, Kicukiro Kagarama Niboyi");
    expect(h.keepOtherHome).toHaveBeenCalledWith("b1", expect.objectContaining({ area: "Kagarama", bedrooms: 1, rent: 200_000 }));
    expect(a).toMatchObject({ kind: "availability", answer: "RENTED" });
    expect(h.send).not.toHaveBeenCalled();
    // still asks to come: the line will show it to tenants looking there
    expect(h.created[0]!.body).toMatch(/show it to tenants looking in Kagarama\. Can we come/);
  });

  it("the same offer on a reply with no live ask is still captured and answered once", async () => {
    noAsk();
    const a = await reply("Hello, we have another choice at KABEZA 2bedrooms for 350k");
    expect(a).toMatchObject({ kind: "home", listingId: 9001, matched: true });
    expect(h.keepOtherHome).toHaveBeenCalledWith("b1", expect.objectContaining({ rent: 350_000, bedrooms: 2 }));
    expect(h.created).toHaveLength(1);
    expect(h.created[0]!.label).toBe("auto-offer:9001");
    expect(h.created[0]!.body).toMatch(/Can we come/);
    expect((a as { reply: { text: string } }).reply.text).toBe(h.created[0]!.body);
  });

  it("an offer said twice thanks the broker once", async () => {
    noAsk();
    h.db.outboundMessage.count.mockResolvedValue(1); // auto-offer:9001 already went
    const a = await reply("we have 2 bedroom in Kabeza 350k");
    expect(a).toMatchObject({ kind: "home", listingId: 9001, reply: null });
    expect(h.created).toHaveLength(0);
  });
});

describe("ordinary answers still parse (nothing is captured, nothing new is said)", () => {
  it("'Taken' to an availability ask: marked rented, no lead, the usual thanks", async () => {
    liveAvailabilityAsk();
    const a = await reply("Taken");
    expect(h.applyAnswer).toHaveBeenCalledWith(6603, "RENTED", "250788111222", "typed");
    expect(a).toMatchObject({ kind: "availability", answer: "RENTED" });
    expect(h.keepOtherHome).not.toHaveBeenCalled();
    expect(h.created[0]!.body).not.toMatch(/Can we come/);
  });

  it("'Irahari' (it is there): marked available", async () => {
    liveAvailabilityAsk();
    const a = await reply("Irahari");
    expect(h.applyAnswer).toHaveBeenCalledWith(6603, "AVAILABLE", "250788111222", "typed");
    expect(a).toMatchObject({ kind: "availability", answer: "AVAILABLE" });
    expect(h.keepOtherHome).not.toHaveBeenCalled();
  });

  it("a rent beside a live availability ask is that home's price, not another home", async () => {
    liveAvailabilityAsk();
    await reply("2 bedrooms Kabeza 300k");
    expect(h.keepOtherHome).not.toHaveBeenCalled();
  });

  it("with nothing live, a bare 'Thanks' or a price with no place is not an offer", async () => {
    noAsk();
    expect(await reply("Thanks")).toEqual({ kind: "none" });
    expect(await reply("Ok 150k")).toEqual({ kind: "none" });
    expect(h.keepOtherHome).not.toHaveBeenCalled();
  });
});

describe("readLooseOffer and the broker's answer", () => {
  it("reads a rent beside a place or a size, or photos", () => {
    expect(readLooseOffer("we have 2 bedroom in Kimironko 300k", 0)).toMatchObject({ area: "Kimironko", bedrooms: 2, rent: 300_000 });
    expect(readLooseOffer("Price 200k", 3)).toMatchObject({ rent: 200_000 });
    expect(readLooseOffer("Price 200k", 0)).toBeNull();
    expect(readLooseOffer("see https://vm.tiktok.com/abc", 0)).toBeNull();
  });
  it("in a live ask only 'another / I have' counts", () => {
    expect(readLooseOffer("2 bedrooms Kabeza 300k", 0, { liveAsk: true })).toBeNull();
    expect(readLooseOffer("I have another in Kabeza 2 bedrooms 300k", 0, { liveAsk: true })).toMatchObject({ rent: 300_000 });
  });
  it("answers in the broker's language, with two slots", () => {
    const slots = ["Thu 3 Dec, 16:00", "Sat 5 Dec, 10:00"];
    expect(offerAckMessage("s", "EN", { slots, matched: true })).toContain("Can we come Thu 3 Dec, 16:00 or Sat 5 Dec, 10:00?");
    expect(offerAckMessage("s", "FR", { slots, matched: true })).toMatch(/locataire.*Pouvons-nous passer le Thu 3 Dec, 16:00 ou le Sat 5 Dec, 10:00/s);
    expect(offerAckMessage("s", "RW", { slots, matched: true })).toMatch(/Twaza Thu 3 Dec, 16:00 cyangwa Sat 5 Dec, 10:00/);
  });
});
