/**
 * The demand-led broker brief (brief-pure.ts, brief.ts, 2026-11-29): who it reaches, the words, the caps, and what
 * /monetize counts. The database and the outbox are stubbed; what is pinned is the decision.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const h = vi.hoisted(() => ({
  db: {
    agentTask: { findUnique: vi.fn() },
    agentEvent: { count: vi.fn() },
    broker: { findMany: vi.fn(), updateMany: vi.fn() },
    brokerRequest: { findMany: vi.fn() },
    outboundMessage: { findMany: vi.fn() },
  },
  sent: [] as { to: string; body: string; kind: string; label: string; brokerId?: string; tenantRequestId?: string }[],
  events: [] as unknown[],
  gate: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: h.db }));
vi.mock("@/components/agent/broker", () => ({ appendTaskEvents: async (_t: string, rows: unknown[]) => void h.events.push(...rows), wasIntroduced: async () => false }));
vi.mock("@/components/agent/broker-sends", () => ({ gateForTask: h.gate }));
vi.mock("@/components/agent/demand", () => ({ openDemand: async () => ({ requestId: "req1", asked: 0 }), optInDemand: async () => true }));
vi.mock("@/components/agent/whatsapp", () => ({ sendMessages: async (m: (typeof h.sent)[number][]) => void h.sent.push(...m) }));
vi.mock("@/components/agent/viewing-loop", () => ({ offerSlots: async () => [new Date("2026-12-03T14:00:00Z"), new Date("2026-12-05T08:00:00Z")] }));

import { BRIEF_BROKERS, BRIEF_LABEL, briefBlock, briefCounts, briefDue, briefMessage, briefNeed, brokerOfferLine, pickBriefBrokers, readsAsOffer, type BriefBroker } from "@/components/agent/brief-pure";
import { queueDemandBrief } from "@/components/agent/brief";
import { EMPTY_REQUIREMENTS, type Requirements } from "@/components/agent/requirements";

const now = new Date("2026-11-30T10:00:00Z"); // 12:00 in Kigali
const hoursAgo = (n: number) => new Date(now.getTime() - n * 3_600_000);
const req: Requirements = { ...EMPTY_REQUIREMENTS, stay: "long", neighbourhood: "Kimironko", district: "GASABO", bedrooms: 1, maxPrice: 150_000 };

const broker = (id: string, over: Partial<BriefBroker> = {}): BriefBroker & { name: string } => ({
  id, name: id, kind: "BROKER", phones: [`+25078${id.replace(/\D/g, "").padStart(7, "0")}`], districts: ["GASABO"], neighbourhoods: ["Kimironko"], zoneSlugs: [], stays: ["month"],
  priceMin: 80_000, priceMax: 200_000, lastSeenAt: hoursAgo(24), asks: 0, answers: 0, optOut: false, replyMinutes: null, askedLong: 0, answeredLong: 0, lastContactAt: null, heldToday: false, ...over,
});

describe("when a brief is due", () => {
  it("only for a real brief with fewer than two homes a broker confirmed", () => {
    expect(briefDue(0, true)).toBe(true);
    expect(briefDue(1, true)).toBe(true);
    expect(briefDue(2, true)).toBe(false);
    expect(briefDue(0, false)).toBe(false);
  });
});

describe("who is briefed", () => {
  it("a broker who answers is briefed a day after the last message; one who has not waits three days", () => {
    const answers = { askedLong: 4, answeredLong: 2 };
    expect(briefBlock(broker("1", { ...answers, lastContactAt: hoursAgo(25) }), now)).toBeNull();
    expect(briefBlock(broker("1", { ...answers, lastContactAt: hoursAgo(23) }), now)).toBe("recent");
    expect(briefBlock(broker("1", { ...answers, lastTwoSilent: true, lastContactAt: hoursAgo(25) }), now)).toBe("recent");
    expect(briefBlock(broker("1", { askedLong: 1, answeredLong: 0, lastContactAt: hoursAgo(25) }), now)).toBe("recent");
    expect(briefBlock(broker("1", { ...answers, heldToday: true, lastContactAt: hoursAgo(25) }), now)).toBe("today");
  });
  it("a broker asked yesterday who answers is briefed ahead of one who never has", () => {
    const yes = broker("1", { askedLong: 4, answeredLong: 2, lastContactAt: hoursAgo(30) });
    const never = broker("2", { askedLong: 0, answeredLong: 0 });
    expect(pickBriefBrokers([never, yes], req, now).map((b) => b.id)).toEqual(["1", "2"]);
  });
  it("never a broker messaged in the last 72 h, nor one holding today's message, nor one who never answers", () => {
    expect(briefBlock(broker("1", { lastContactAt: hoursAgo(71) }), now)).toBe("recent");
    expect(briefBlock(broker("1", { lastContactAt: hoursAgo(73) }), now)).toBeNull();
    expect(briefBlock(broker("1", { heldToday: true }), now)).toBe("today");
    expect(briefBlock(broker("1", { askedLong: 3, answeredLong: 0 }), now)).toBe("silent");
    expect(briefBlock(broker("1", { askedLong: 3, answeredLong: 1 }), now)).toBeNull();
    expect(briefBlock(broker("1", { optOut: true }), now)).toBe("opted-out");
    expect(briefBlock(broker("1", { relationship: "PAUSED" }), now)).toBe("paused");
  });

  it("at most five, the most responsive first, from the tenant's area only", () => {
    const pool = [
      ...Array.from({ length: 8 }, (_, i) => broker(`${i + 1}`, { askedLong: 10, answeredLong: i })),
      broker("far", { districts: ["NYARUGENGE"], neighbourhoods: [] }),
      broker("recent", { askedLong: 10, answeredLong: 10, lastContactAt: hoursAgo(10) }),
    ];
    const picked = pickBriefBrokers(pool, req, now);
    expect(picked).toHaveLength(BRIEF_BROKERS);
    expect(picked.map((b) => b.id)).toEqual(["8", "7", "6", "5", "4"]);
  });
});

describe("the words", () => {
  const slots = [{ en: "Thu 3 Dec, 16:00", rw: "Kane 3 Ukw, 16:00", fr: "jeu. 3 déc. à 16:00" }, { en: "Sat 5 Dec, 10:00", rw: "Gat 5 Ukw, 10:00", fr: "sam. 5 déc. à 10:00" }];

  it("names the need and the two times, in the broker's language, and promises nothing about a home", () => {
    expect(briefNeed(req)).toBe("1-bed, Kimironko, up to 150k");
    const en = briefMessage(req, { introduce: false, name: "Eric", lang: "EN", slots });
    expect(en).toMatch(/^Hi Eric, Mkan here\./);
    expect(en).toContain("ready to view this week: 1-bed, Kimironko, up to 150k");
    expect(en).toContain("Do you have one free?");
    expect(en).toContain("Thu 3 Dec, 16:00 or Sat 5 Dec, 10:00");
    expect(briefMessage(req, { introduce: false, lang: "RW", slots })).toMatch(/Muraho/);
    expect(briefMessage(req, { introduce: false, lang: "FR", slots })).toMatch(/Avez-vous un logement libre/);
    const intro = briefMessage(req, { introduce: true, lang: "EN", slots });
    expect(intro).toMatch(/this is Mkan/);
    expect(intro).toMatch(/reply stop/);
    expect(en).not.toMatch(/human|person from|guarantee/i);
  });

  it("the offer line to the tenant is the broker's word, never verified data", () => {
    const line = brokerOfferLine("en", { place: "Gikondo", bedrooms: 2, priceMonth: 200_000 });
    expect(line).toContain("2-bed, Gikondo, 200k a month");
    expect(line).toMatch(/broker's word, not checked by Mkan/);
    expect(brokerOfferLine("rw", { place: "Gikondo", bedrooms: 2, priceMonth: 200_000 })).toMatch(/Mkan ntirabigenzura/);
  });

  it("a reply is an offer when it names a priced home, or sends a link, a video or photos", () => {
    const none = { price: null, priceUsd: null, place: null, bedrooms: null };
    expect(readsAsOffer("I have one in Gikondo 2 bed 200k", 0, { price: 200_000, priceUsd: null, place: "Gikondo", bedrooms: 2 })).toEqual({ priced: true, link: null });
    expect(readsAsOffer("see https://vm.tiktok.com/abc", 0, none)).toEqual({ priced: false, link: "https://vm.tiktok.com/abc" });
    expect(readsAsOffer("ok", 2, none)).toEqual({ priced: false, link: null });
    expect(readsAsOffer("ok let me check", 0, none)).toBeNull();
  });
});

describe("what /monetize counts", () => {
  it("briefsSent per tenant request × broker; briefsWithOffer once per broker however often they offer", () => {
    const sent = (briefId: string, brokerId: string) => ({ kind: "broker_contact_started", payload: { brief: true, briefId, brokerId } });
    const offer = (briefId: string, brokerId: string) => ({ kind: "broker_replied", payload: { brief: true, briefId, brokerId, offered: { text: "x" } } });
    const events = [
      sent("r1", "b1"), sent("r1", "b2"), sent("r1", "b3"), sent("r2", "b1"),
      offer("r1", "b2"), offer("r1", "b2"), offer("r2", "b1"),
      // not briefs: a demand ask, an availability answer
      { kind: "broker_contact_started", payload: { demand: true, count: 3 } },
      { kind: "broker_replied", payload: { listingId: 9, answer: "rented", offered: { place: "Gikondo" } } },
    ];
    expect(briefCounts(events)).toEqual({ briefsSent: 4, briefsWithOffer: 2 });
    expect(briefCounts([])).toEqual({ briefsSent: 0, briefsWithOffer: 0 });
  });
});

describe("brokers who answer are briefed first", () => {
  // The unknown one fits better on every count; the answering ones have old ads and no neighbourhood on record.
  const unknown = broker("1");
  const answered = broker("2", { neighbourhoods: [], lastSeenAt: hoursAgo(24 * 60), askedLong: 3, answeredLong: 1, answerMinutes: 120 });
  const faster = broker("3", { neighbourhoods: [], lastSeenAt: hoursAgo(24 * 60), askedLong: 3, answeredLong: 1, answerMinutes: 10 });
  const wrote = broker("4", { neighbourhoods: [], lastSeenAt: hoursAgo(24 * 60), lastReplyAt: hoursAgo(48) });

  it("answered an ask (the faster first), then wrote lately, then never heard from", () => {
    expect(pickBriefBrokers([unknown, wrote, answered, faster], req, now).map((b) => b.id)).toEqual(["3", "2", "4", "1"]);
    expect(pickBriefBrokers([unknown, faster], req, now, 1).map((b) => b.id)).toEqual(["3"]);
  });

  it("one who answered but was silent on the last two loses the lead, and answering never beats the wrong area", () => {
    const quiet = { ...faster, lastTwoSilent: true };
    expect(pickBriefBrokers([unknown, quiet], req, now).map((b) => b.id)).toEqual(["1", "3"]);
    expect(pickBriefBrokers([unknown, { ...faster, districts: ["KICUKIRO"] }], req, now).map((b) => b.id)).toEqual(["1"]);
  });

  it("a broker the outbox is resting is not picked", () => {
    expect(briefBlock(broker("1", { sentAts: [hoursAgo(100), hoursAgo(200)] }), now)).toBe("resting");
    expect(briefBlock(broker("1", { sentAts: [hoursAgo(100), hoursAgo(200)], lastReplyAt: hoursAgo(90) }), now)).toBeNull();
  });
});

describe("queueDemandBrief respects every cap", () => {
  const pool = [broker("1"), broker("2"), broker("3"), broker("4"), broker("5"), broker("6"), broker("7"), broker("8")];

  beforeEach(() => {
    vi.clearAllMocks();
    h.sent.length = 0;
    h.events.length = 0;
    process.env.MKAN_WA_OUTBOX = "1";
    vi.setSystemTime(now);
    h.gate.mockResolvedValue({ ok: true, waPhone: "250788000111" });
    h.db.agentTask.findUnique.mockResolvedValue({ id: "t1", profileId: "p1", requirements: req, locale: "en" });
    h.db.agentEvent.count.mockResolvedValue(0);
    h.db.broker.findMany.mockResolvedValue(pool.map((b) => ({ ...b, userId: null, contactName: null, relationship: "ACTIVE", preferredLanguage: "EN" })));
    h.db.broker.updateMany.mockResolvedValue({ count: 5 });
    h.db.brokerRequest.findMany.mockResolvedValue([]);
    h.db.outboundMessage.findMany.mockResolvedValue([]);
  });

  it("queues one BROKER_ASK brief for five brokers, each with its own AgentEvent", async () => {
    const res = await queueDemandBrief("t1", now);
    expect(res.sent).toBe(5);
    expect(h.sent).toHaveLength(5);
    expect(h.sent.every((m) => m.kind === "BROKER_ASK" && m.label.startsWith(BRIEF_LABEL) && m.tenantRequestId === "req1" && !!m.brokerId)).toBe(true);
    expect(h.sent[0]!.body).toContain("Thu 3 Dec");
    expect(briefCounts(h.events.map(([kind, , payload]) => ({ kind, payload })) as never)).toEqual({ briefsSent: 5, briefsWithOffer: 0 });
  });

  it("skips a broker who has a message queued or sent today, and one asked within 72 h", async () => {
    h.db.outboundMessage.findMany.mockImplementation(async (q: { where: { status: unknown } }) => q.where.status === "FAILED" ? [] : [
      { to: pool[0]!.phones[0], status: "QUEUED", createdAt: hoursAgo(1), sentAt: null, label: "Eric" },
      { to: pool[1]!.phones[0], status: "SENT", createdAt: hoursAgo(50), sentAt: hoursAgo(50), label: "Eric" },
      // the line's own thanks do not count as an ask
      { to: pool[2]!.phones[0], status: "SENT", createdAt: hoursAgo(5), sentAt: hoursAgo(5), label: "auto-ack" },
    ]);
    const res = await queueDemandBrief("t1", now);
    const to = h.sent.map((m) => m.to);
    expect(res.sent).toBe(5);
    expect(to).not.toContain(pool[0]!.phones[0]);
    expect(to).not.toContain(pool[1]!.phones[0]);
    expect(to).toContain(pool[2]!.phones[0]);
  });

  it("skips a number WhatsApp said does not exist", async () => {
    h.db.outboundMessage.findMany.mockImplementation(async (q: { where: { status: unknown } }) => (q.where.status === "FAILED" ? [{ to: pool[0]!.phones[0] }] : []));
    expect((await queueDemandBrief("t1", now)).sent).toBe(5);
    expect(h.sent.map((m) => m.to)).not.toContain(pool[0]!.phones[0]);
  });

  it("does nothing for the same tenant within 72 h, when sends are gated off, or when the outbox is off", async () => {
    h.db.agentEvent.count.mockResolvedValue(1);
    expect(await queueDemandBrief("t1", now)).toMatchObject({ sent: 0, why: "already" });
    h.db.agentEvent.count.mockResolvedValue(0);
    h.gate.mockResolvedValue({ ok: false, why: "sends-off", waPhone: "250788000111" });
    expect(await queueDemandBrief("t1", now)).toMatchObject({ sent: 0, why: "gate" });
    h.gate.mockResolvedValue({ ok: true, waPhone: "250788000111" });
    delete process.env.MKAN_WA_OUTBOX;
    expect(await queueDemandBrief("t1", now)).toMatchObject({ sent: 0, why: "outbox-off" });
    expect(h.sent).toHaveLength(0);
  });
});

describe("briefSlotsFrom", () => {
  it("a brief written at night counts its times from the next morning's send, with time to answer", async () => {
    const { briefSlotsFrom } = await import("@/components/agent/brief-pure");
    expect(briefSlotsFrom(new Date("2026-12-15T18:31:00Z")).toISOString()).toBe("2026-12-16T10:00:00.000Z"); // 20:31 → 08:00 + 4 h
    expect(briefSlotsFrom(new Date("2026-12-16T08:00:00Z")).toISOString()).toBe("2026-12-16T12:00:00.000Z");
  });
});
