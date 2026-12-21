/** The free matchmaker (databayt/mkan#152, #175): a tenant likes a home → both get a number at once → one thumb the day after. Every phone here is made up. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { brokerCalled, connectedBrokerMessage, connectedTenantMessage, exchangedBrokerMessage, exchangedTenantMessage, likesShownHome, isRealPhone, readFeeAnswer, readThumb, wantsBroker } from "@/components/agent/connect-pure";

vi.mock("server-only", () => ({}));

const TENANT = "+250788000001";
const BROKER = "250788000002";
const AT = new Date("2026-12-16T09:00:00Z");
type Msg = { kind: string; to: string; body: string; label: string };

const h = vi.hoisted(() => ({
  state: new Map<string, unknown>(),
  sent: [] as Msg[],
  lastLabel: "connect-check",
  labels: ["connect-ask:7"],
  gate: true,
  newer: 0,
  fee: null as number | null,
  phones: ["+250788000002"] as string[],
  lostAt: null as Date | null,
  taken: false,
  fresh: false,
  introduced: false,
  optOut: false,
  applied: vi.fn(),
  saved: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    listing: { findUnique: async () => ({ title: "Home in Gikondo", lostAt: h.lostAt }), update: async () => ({}) },
    listingBroker: {
      findFirst: async () => ({ broker: { id: "b1", name: "Test Broker", contactName: null, phones: h.phones, whatsapp: null, optOut: h.optOut, preferredLanguage: "EN", lastReplyAt: null } }),
    },
    brokerRequest: { findFirst: async () => null, findMany: async () => [] },
    agentTask: { findUnique: async () => ({ requirements: { bedrooms: 2, district: "GASABO" }, messages: [] }) },
    broker: {
      findUnique: async () => ({ name: "Test Broker", contactName: null, preferredLanguage: "EN", visitFee: h.fee, optOut: false }),
      update: async (q: { data: unknown }) => h.saved(q.data),
    },
    outboundMessage: { findFirst: async () => ({ label: h.lastLabel }), findMany: async () => h.labels.map((label) => ({ label })), count: async () => h.newer },
    waState: {
      deleteMany: async (q: { where: { key: string } }) => h.state.delete(q.where.key),
      findMany: async (q: { where: { key: { startsWith: string } } }) => [...h.state].filter(([k]) => k.startsWith(q.where.key.startsWith)).map(([key, value]) => ({ key, value })),
    },
  },
}));
vi.mock("@/components/agent/wa-state", () => ({
  readState: async (k: string, d: unknown) => h.state.get(k) ?? d,
  writeState: async (k: string, v: unknown) => void h.state.set(k, v),
}));
vi.mock("@/components/agent/whatsapp", () => ({ postSlackCard: async () => {}, sendMessages: async (rows: Msg[]) => void h.sent.push(...rows) }));
vi.mock("@/components/agent/broker", () => ({
  appendTaskEvent: async () => {},
  applyAnswer: h.applied,
  brokerVerdicts: async (ids: number[]) => ({ taken: new Set(h.taken ? ids : []), fresh: new Set(h.fresh ? ids : []) }),
  wasIntroduced: async () => h.introduced,
  markIntroduced: async () => void (h.introduced = true),
}));
vi.mock("@/components/agent/relay-words", () => ({ inLanguage: async (t: string) => `[tr] ${t}` }));
vi.mock("@/components/agent/broker-sends", () => ({ gateForTask: async () => ({ ok: h.gate }) }));
vi.mock("@/components/agent/deal", () => ({ visitFeeSaid: async () => "Mkan is free. This broker asks 5K for the visit." }));

const load = () => import("@/components/agent/connect");
/** A question still open from before 12-21, when the broker was asked first. */
const ask = async () => void h.state.set("connect-ask:250788000002", { listingId: 7, brokerId: "b1", title: "Home in Gikondo", waiting: [{ taskId: "t1", tenant: TENANT, lang: "en", at: AT.toISOString() }], at: AT.toISOString(), need: "They're looking for 2 bedrooms in Gasabo.", lang: "EN" });
const swap = async (over: { listingId?: number; taskId?: string } = {}) => (await load()).exchangeNumbers({ taskId: "t1", listingId: 7, tenant: TENANT, lang: "en", now: AT, ...over });

beforeEach(() => {
  h.state.clear();
  h.sent.length = 0;
  h.lastLabel = "connect-check";
  h.labels = ["connect-ask:7"];
  h.gate = true;
  h.newer = 0;
  h.fee = null;
  h.phones = ["+250788000002"];
  h.lostAt = null;
  h.taken = h.fresh = h.introduced = h.optOut = false;
  h.applied.mockClear();
  h.saved.mockClear();
  vi.stubEnv("MKAN_VIEWING_MODE", "free");
});

describe("the words", () => {
  it.each(["Can I talk to the broker?", "give me the owner's number", "I want to speak with the landlord please", "broker contact", "je veux parler au courtier", "nimero ya komisiyoneri", "أريد رقم الوسيط", "Umpe number ye muvugishe kuri call", "Mpa number ye", "give me his number", "Can I call him?", "donnez-moi son numéro", "أعطني رقمه"])("asks for the broker: %s", (t) => expect(wantsBroker(t)).toBe(true));
  it.each(["I'm looking for 2 bedrooms in Remera", "can we talk?", "is it still available?", "I don't want to talk to a broker", "is there an agent fee?", "my number is 0788000001", "what is the number of bedrooms?", "send me the photos", "mpa amafoto", "nimero yanjye ni 0788000001"])("does not: %s", (t) => expect(wantsBroker(t)).toBe(false));
  it("no money, no terms, no chasing in anything either side reads", () => {
    const all = [exchangedBrokerMessage({ title: "x", tenant: TENANT, introduce: true }), exchangedTenantMessage("en", { title: "x", broker: "T", phone: "1", confirmed: false }), connectedBrokerMessage({ title: "x", tenants: [TENANT] }), connectedTenantMessage("en", { title: "x", broker: "T", phone: "1" })].join(" ");
    expect(all).not.toMatch(/10 ?%|share of|commission|signed|someone from Mkan/i);
  });
  it("reads a thumb and leaves a sentence alone", () => {
    expect([readThumb("👍🏾"), readThumb("👎"), readThumb("Yes"), readThumb("Oya"), readThumb("yes but he asked for more money")]).toEqual(["up", "down", "up", "down", null]);
  });
  it("reads a fee", () => {
    expect([readFeeAnswer("5000"), readFeeAnswer("5k"), readFeeAnswer("10,000 rwf"), readFeeAnswer("0"), readFeeAnswer("Oya"), readFeeAnswer("the house is 300k"), readFeeAnswer("2")]).toEqual([5000, 5000, 10000, 0, 0, null, null]);
  });
  it("an internal WhatsApp id is not a phone", () => {
    expect([isRealPhone(TENANT), isRealPhone("+249900000000"), isRealPhone("+123456789012345")]).toEqual([true, true, false]);
  });
});

describe("a tenant likes a home", () => {
  it("each side gets the other's number at once, with what to do first", async () => {
    const said = await swap();
    expect(said).toContain("+250788000002");
    expect(said).toContain("Ask first if it's still free");
    expect(said).toMatch(/don't pay anything before you see it/);
    expect(said).toContain("they have your number too");
    expect(said).toContain("5K");
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toMatchObject({ to: "+250788000002", label: "auto-connected:7" });
    expect(h.sent[0]!.body).toContain(TENANT);
    expect(h.sent[0]!.body).toMatch(/Say stop/);
  });
  it("said again: the number again, nothing twice to the broker", async () => {
    await swap();
    expect(await swap()).toContain("+250788000002");
    expect(h.sent).toHaveLength(1);
  });
  it("a fresh yes is told as one; a broker who knows us is not introduced again", async () => {
    h.fresh = h.introduced = true;
    expect(await swap()).toContain("They told us it's free");
    expect(h.sent[0]!.body).not.toMatch(/Say stop|for free/);
  });
  it.each([
    ["a team or test chat, or sends switched off", () => void (h.gate = false)],
    ["a home off the market", () => void (h.lostAt = AT)],
    ["a home a broker called rented", () => void (h.taken = true)],
    ["a broker who said stop", () => void (h.optOut = true)],
    ["a broker on the tenant's own number", () => void (h.phones = [TENANT])],
    ["a broker with no real number", () => void (h.phones = ["123456789012345"])],
    ["a mode where Mkan attends", () => void vi.stubEnv("MKAN_VIEWING_MODE", "rep")],
  ])("shares nothing for %s", async (_name, set) => {
    set();
    expect(await swap()).toBeNull();
    expect(h.sent).toHaveLength(0);
    expect(h.state.size).toBe(0);
  });
  it("a sixth broker in a day is not shared", async () => {
    for (const listingId of [1, 2, 3, 4, 5]) await swap({ listingId });
    h.sent.length = 0;
    expect(await swap({ listingId: 6 })).toContain("five brokers");
    expect(h.sent).toHaveLength(0);
  });
  it("a broker is called by a whole name, never by a number", () => {
    expect(["Lyne Real Estate", "0788 123 425", "+250788123425", "🏠 Eric", "Home 24", "  ", null].map(brokerCalled)).toEqual(["Lyne Real Estate", null, null, "Eric", "Home 24", null, null]);
  });
  it("a plain yes under a price question is not a like", () => {
    expect([likesShownHome("Want to see it?"), likesShownHome("400k a month. Too much?"), likesShownHome("Is the price OK for you?"), likesShownHome(null)]).toEqual([true, false, false, true]);
  });
});

describe("the broker's word after an exchange", () => {
  const word = async (text: string) => {
    await swap();
    h.sent.length = 0;
    h.lastLabel = "auto-connected:7";
    return (await load()).answerExchange(BROKER, text, AT);
  };
  it("taken: the home leaves and the tenant hears it", async () => {
    expect(await word("taken")).toEqual({ outcome: "taken", listingId: 7 });
    expect(h.applied).toHaveBeenCalledWith(7, "RENTED", BROKER, "typed");
    expect(h.sent[0]).toMatchObject({ to: TENANT });
  });
  it("still available: the tenant hears it; a bare yes changes nothing", async () => {
    expect(await word("Yes it's still available")).toMatchObject({ outcome: "free" });
    expect(h.sent[0]!.body).toContain("still free");
    expect(await word("Yes")).toMatchObject({ outcome: "noted" });
    expect(h.sent).toHaveLength(0);
  });
  it("not when something newer was asked", async () => {
    await swap();
    h.lastLabel = "@handle";
    expect(await (await load()).answerExchange(BROKER, "taken", AT)).toBeNull();
  });
});

describe("words passed on", () => {
  it("only between two who are connected, and the answer comes back once translated", async () => {
    const m = await load();
    expect(await m.tellBroker({ taskId: "t1", listingId: 7, words: "Is 2 months ok?", now: AT })).toBe("not-connected");
    await swap();
    h.sent.length = 0;
    expect(await m.tellBroker({ taskId: "t1", listingId: 7, words: "Is 2 months ok?", now: AT })).toBe("sent");
    expect(h.sent[0]).toMatchObject({ to: "+250788000002", label: "auto-relay:7" });
    h.lastLabel = "auto-relay:7";
    expect(await m.answerRelay(BROKER, "Yego, amezi 2", AT)).toEqual({ listingId: 7 });
    expect(h.sent[1]).toMatchObject({ to: TENANT });
    expect(h.sent[1]!.body).toContain("[tr] Yego, amezi 2");
  });
  it("one tenant at a time per broker", async () => {
    const m = await load();
    await swap();
    await swap({ taskId: "t2" });
    await m.tellBroker({ taskId: "t1", listingId: 7, words: "a", now: AT });
    expect(await m.tellBroker({ taskId: "t2", listingId: 7, words: "b", now: AT })).toBe("busy");
  });
});

describe("the broker answers", () => {
  const answer = async (text: string) => {
    await ask();
    h.sent.length = 0;
    return (await load()).answerConnect(BROKER, text, AT);
  };
  it("yes: each gets the other's number, the tenant the fee", async () => {
    const r = await answer("Yes");
    expect(r).toMatchObject({ outcome: "connected", listingId: 7 });
    expect(r!.reply).toContain(TENANT);
    expect(h.sent[0]).toMatchObject({ to: TENANT });
    expect(h.sent[0]!.body).toContain("+250788000002");
    expect(h.sent[0]!.body).toContain("5K");
  });
  it("no: no number moves", async () => {
    expect(await answer("No")).toMatchObject({ outcome: "declined" });
    expect(h.sent[0]!.body).not.toContain("788000002");
    expect(h.applied).not.toHaveBeenCalled();
  });
  it("taken: the home leaves, the tenant hears it", async () => {
    expect(await answer("Sorry it's taken")).toMatchObject({ outcome: "taken" });
    expect(h.applied).toHaveBeenCalledWith(7, "RENTED", BROKER, "typed");
    expect(h.sent[0]!.body).toContain("is taken");
  });
  it("a question gets the tenant's need once, and the yes after it still connects", async () => {
    expect(await answer("Budget?")).toMatchObject({ outcome: "explained", reply: expect.stringContaining("May we share your numbers") });
    expect(await (await load()).answerConnect(BROKER, "Budget?", AT)).toBeNull();
    h.labels = ["auto-answer", "auto-connect-ask:7", "connect-ask:7"];
    expect(await (await load()).answerConnect(BROKER, "Yes", AT)).toMatchObject({ outcome: "connected" });
  });
  it("a yes to a newer question shares nothing", async () => {
    await ask();
    h.sent.length = 0;
    h.labels = ["@handle", "connect-ask:7"];
    expect(await (await load()).answerConnect(BROKER, "Yes", AT)).toBeNull();
    expect(h.sent).toHaveLength(0);
  });
  it("asks the visit fee once, and keeps the answer", async () => {
    expect((await answer("Yes"))!.reply).toContain("fee for the visit");
    expect(await (await load()).answerFee(BROKER, "5000", AT)).toBe(5000);
    expect(h.saved).toHaveBeenCalledWith({ visitFee: 5000 });
    expect((await answer("Yes"))?.reply ?? "").not.toContain("fee for the visit");
  });
  it("a bare no to a newer question is not a fee of 0", async () => {
    await answer("Yes");
    h.newer = 1;
    expect(await (await load()).answerFee(BROKER, "No", AT)).toBeNull();
  });
});

describe("after", () => {
  const later = (hours: number) => new Date(AT.getTime() + hours * 3_600_000);
  it("one check-in to each side the next day, never twice; a thumb closes it", async () => {
    const m = await load();
    await ask();
    await m.answerConnect(BROKER, "Yes", AT);
    h.sent.length = 0;
    expect((await m.connectSweep(later(2))).checked).toBe(0);
    expect((await m.connectSweep(later(24))).checked).toBe(1);
    expect((await m.connectSweep(later(25))).checked).toBe(0);
    expect(h.sent.map((s) => s.to)).toEqual([TENANT, "+250788000002"]);
    expect(await m.answerCheckIn(TENANT, "👎", "en", later(25))).toMatchObject({ up: false });
    expect(await m.answerCheckIn(TENANT, "👎", "en", later(26))).toBeNull();
    expect(h.state.get("connected:t1:7")).toMatchObject({ tenantThumb: "down" });
  });
  it.each(["a message about something else came first", "we sent them something newer"])("a yes is not a thumb when %s", async (why) => {
    const m = await load();
    await ask();
    await m.answerConnect(BROKER, "Yes", AT);
    await m.connectSweep(later(24));
    if (why.startsWith("a message")) expect(await m.answerCheckIn(TENANT, "do you have a 3 bedroom?", "en", later(25))).toBeNull();
    else h.lastLabel = "tenant-deal-sheet";
    expect(await m.answerCheckIn(TENANT, "yes", "en", later(25))).toBeNull();
  });
  it("silence for two days is said plainly, once", async () => {
    const m = await load();
    await ask();
    h.sent.length = 0;
    expect((await m.connectSweep(later(49))).closed).toBe(1);
    expect((await m.connectSweep(later(50))).closed).toBe(0);
    expect(h.sent[0]!.body).toContain("couldn't reach");
  });
});

describe("the words that start a connection", () => {
  it.each(["connect me with the broker", "yes connect me", "Connect me please", "nimero ya broker", "Can I talk to the broker?"])("%s", async (t) => {
    const { wantsBroker } = await import("@/components/agent/connect-pure");
    expect(wantsBroker(t)).toBe(true);
  });
  it.each(["yes", "connect me to wifi?", "don't call the broker", "is the broker fee 10k?"])("not: %s", async (t) => {
    const { wantsBroker } = await import("@/components/agent/connect-pure");
    expect(wantsBroker(t)).toBe(false);
  });
});
