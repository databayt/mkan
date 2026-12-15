/**
 * Free mode (MKAN_VIEWING_MODE, the default since 2026-12-09, databayt/mkan#128): the broker said the home is free, the tenant
 * names a time, and it is BOOKED — the broker is told, not asked a second time. A later "another time" or "taken" from the
 * broker re-uses the countered / taken outcomes. Database and sends are mocked.
 */
// The rep-attendance rules under test (gap, days off, "Osman comes") are `rep` mode; free is the default since 2026-12-09.
delete process.env.MKAN_VIEWING_MODE; // the default: free
import { beforeEach, describe, expect, it, vi } from "vitest";

type Msg = { kind: string; to: string; body: string; label: string };
const state = new Map<string, unknown>();
const sent: Msg[] = [];
const cards: string[] = [];
type Booking = { taskId: string; listingId: number; at: Date; place?: string | null; share?: unknown };
const bookViewing = vi.fn<(i: Booking) => Promise<{ visitId: number; dealId: string; share: null; economics: string }>>(async () => ({ visitId: 18, dealId: "d1", share: null, economics: "" }));
const applyAnswer = vi.fn<(...a: unknown[]) => Promise<void>>(async () => {});
let gate: { ok: boolean; why?: string; waPhone: string | null } = { ok: true, waPhone: "+250720000019" };
let yesRow: { brokerUserId: string; respondedAt: Date; broker: { phoneNumber: string | null } } | null = { brokerUserId: "u1", respondedAt: new Date("2026-11-16T08:00:00+02:00"), broker: { phoneNumber: "+250720000011" } };
let brokerRow: { id: string; name: string; contactName: string | null; preferredLanguage: string | null; sharePct: number | null; shareFlatRwf: number | null; optOut: boolean; relationship: string } = {
  id: "b1",
  name: "Kigali Homes",
  contactName: "Eric",
  preferredLanguage: "EN",
  sharePct: null,
  shareFlatRwf: null,
  optOut: false,
  relationship: "ACTIVE",
};
let visits: { scheduledFor: Date; taskId: string | null; listingId: number }[] = [];
let paid = 0;
const updateMany = vi.hoisted(() => vi.fn(async (_a: unknown) => ({ count: 1 })));
const dealUpdateMany = vi.hoisted(() => vi.fn(async (_a: unknown) => ({ count: 1 })));
const dealEvent = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db", () => ({
  db: {
    listingVisit: { findMany: vi.fn(async () => visits), findFirst: vi.fn(async () => null), update: vi.fn(async () => ({})), updateMany },
    brokerRequest: { findFirst: vi.fn(async () => yesRow) },
    listing: { findUnique: vi.fn(async () => ({ location: null })), count: vi.fn(async () => 0) },
    listingBroker: { findFirst: vi.fn(async () => ({ sourceUrl: "https://www.tiktok.com/@kigali.homes/video/1", listing: { id: 7, sourceUrl: null, isPublished: false, code: null, sourceListingId: "tiktok:1", title: "3-bedroom apartment in Rebero" }, broker: brokerRow })) },
    deal: { count: vi.fn(async () => paid), findFirst: vi.fn(async () => ({ tenantName: "Aline" })), updateMany: dealUpdateMany },
    agentTask: { findUnique: vi.fn(async () => ({ locale: "en", shortlist: [{ id: 7, title: "3-bedroom apartment in Rebero" }] })) },
    broker: { findFirst: vi.fn(async () => brokerRow) },
    waState: {
      deleteMany: vi.fn(async ({ where }: { where: { key: string } }) => {
        state.delete(where.key);
        return { count: 1 };
      }),
      findMany: vi.fn(async () => [...state].filter(([k]) => k.startsWith("viewing-time:")).map(([key, value]) => ({ key, value }))),
    },
  },
}));
vi.mock("@/components/agent/wa-state", () => ({
  readState: async (k: string, empty: unknown) => (state.has(k) ? state.get(k) : empty),
  writeState: async (k: string, v: unknown) => void state.set(k, JSON.parse(JSON.stringify(v))),
}));
vi.mock("@/components/agent/whatsapp", () => ({
  sendMessages: async (m: Msg[]) => {
    sent.push(...m);
    return "queued";
  },
  postSlackCard: async (t: string) => void cards.push(t),
}));
vi.mock("@/components/agent/broker", () => ({ applyAnswer: (...a: unknown[]) => applyAnswer(...a), appendTaskEvent: async () => {}, homeLink: () => "https://www.tiktok.com/@kigali.homes/video/1" }));
vi.mock("@/components/agent/broker-sends", () => ({ gateForTask: async () => gate }));
vi.mock("@/components/agent/deal", () => ({
  agreementOf: (b: { sharePct: number | null } | null) => (b?.sharePct ? { pct: Number(b.sharePct), flatRwf: null } : null),
  bookViewing: (i: Booking) => bookViewing(i),
  viewingAskKey: (p: string) => `viewing-ask:${p.replace(/\D/g, "")}`,
}));
vi.mock("@/components/agent/deal-event", () => ({ dealEvent: (...a: unknown[]) => dealEvent(...a) }));
vi.mock("@/components/agent/deal-intro", () => ({ termsAskKey: (p: string) => `terms-ask:${p.replace(/\D/g, "")}` }));

const { acceptOffered, brokerViewingReply, proposeViewingAuto, settleViewingTime } = await import("@/components/agent/viewing-loop");

const kigali = (s: string) => new Date(`${s}:00+02:00`);
const now = kigali("2026-11-16T10:00"); // Monday
const TENANT = "+250720000019";
const BROKER = "250720000011";
const ask = { taskId: "t1", listingId: 7, at: now.toISOString() };
const pending = () => (state.get(`viewing-time:${BROKER}`) ?? []) as { stage: string; at: string; chasedAt?: string; tenantToldAt?: string }[];
const tenantAsk = () => state.get("viewing-ask:250720000019") as { offered?: string; offeredBy?: string; proposedAt?: string } | undefined;

const marks = () => (state.get(`viewing-booked:${BROKER}`) ?? []) as { listingId: number; at: string; visitId: number }[];

beforeEach(() => {
  state.clear();
  sent.length = 0;
  cards.length = 0;
  bookViewing.mockClear();
  applyAnswer.mockClear();
  updateMany.mockClear();
  dealUpdateMany.mockClear();
  dealEvent.mockClear();
  gate = { ok: true, waPhone: TENANT };
  yesRow = { brokerUserId: "u1", respondedAt: new Date("2026-11-16T08:00:00+02:00"), broker: { phoneNumber: "+250720000011" } };
  brokerRow = { ...brokerRow, sharePct: null, optOut: false, relationship: "ACTIVE" };
  visits = [];
  paid = 0;
  delete process.env.MKAN_VIEWING_AUTO;
  delete process.env.MKAN_REP_WHATSAPP;
  delete process.env.MKAN_VIEWING_MODE;
});

describe("free mode: the broker said the home is free, the tenant names a time", () => {
  it("books at once and TELLS the broker — no second ask", async () => {
    const reply = await proposeViewingAuto(ask, kigali("2026-11-17T10:00"), TENANT, "en", now);
    expect(reply).toBe('Booked: "3-bedroom apartment in Rebero", Tue 17 Nov, 10:00. I\'ve sent you the broker\'s details; you meet them there.');
    expect(bookViewing).toHaveBeenCalledTimes(1);
    expect(bookViewing.mock.calls[0]![0]).toMatchObject({ taskId: "t1", listingId: 7, at: kigali("2026-11-17T10:00") });
    // One message to the broker: told, with the tenant's name and number, an invitation to answer with another time — never a question.
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: "BROKER_REQUEST", to: "+250720000011", label: "auto-viewing-booked:7" });
    expect(sent[0]!.body).toContain("Booked, thank you: Tue 17 Nov, 10:00");
    expect(sent[0]!.body).toContain("Aline +250720000019");
    expect(sent[0]!.body).toContain("reply with another time");
    expect(sent[0]!.body).not.toMatch(/1 = yes|Osman|from Mkan will|share|commission|deposit/i);
    // Nothing waits on the broker: no time ask is open, and the booking is remembered for their later word.
    expect(state.get(`viewing-time:${BROKER}`)).toBeUndefined();
    expect(marks()).toMatchObject([{ listingId: 7, at: kigali("2026-11-17T10:00").toISOString(), visitId: 18 }]);
  });

  it("settles through settleViewingTime with the booked outcome", async () => {
    const r = await settleViewingTime({ by: "tenant", tenant: TENANT, ask, lang: "en", at: kigali("2026-11-17T10:00"), now });
    expect(r).toMatchObject({ outcome: "booked", visitId: 18, dealId: "d1" });
  });

  it("books in every language the tenant writes in, never promising a Mkan person", async () => {
    for (const lang of ["rw", "fr", "ar", "sw"] as const) {
      sent.length = 0;
      const r = await settleViewingTime({ by: "tenant", tenant: TENANT, ask, lang, at: kigali("2026-11-17T10:00"), now });
      expect(r?.outcome).toBe("booked");
      expect(r?.reply).toBeTruthy();
      expect(r?.reply).not.toMatch(/Osman|Mkan/);
    }
  });

  it("skips Mkan's person's diary: his other viewing and days off do not block the time", async () => {
    visits = [{ scheduledFor: kigali("2026-11-17T10:30"), taskId: "other", listingId: 9 }];
    state.set("rep-off:2026-11-17", { at: "x" });
    const r = await settleViewingTime({ by: "tenant", tenant: TENANT, ask, lang: "en", at: kigali("2026-11-17T10:00"), now });
    expect(r?.outcome).toBe("booked");
  });

  it("still keeps the viewing hours and days: a Sunday goes back with the nearest time that works", async () => {
    const r = await settleViewingTime({ by: "tenant", tenant: TENANT, ask, lang: "en", at: kigali("2026-11-22T10:00"), now });
    expect(r?.outcome).toBe("rep-busy");
    expect(r?.reply).toMatch(/Sun 22 Nov, 10:00 is outside viewing hours.*Mon 23 Nov, 09:00/);
    expect(r?.reply).not.toMatch(/Mkan|Osman/);
    expect(bookViewing).not.toHaveBeenCalled();
    expect(sent).toHaveLength(0);
  });

  it("asks the broker, as before, when their yes is older than 72 h", async () => {
    yesRow = { brokerUserId: "u1", respondedAt: new Date("2026-11-12T08:00:00+02:00"), broker: { phoneNumber: "+250720000011" } };
    const r = await settleViewingTime({ by: "tenant", tenant: TENANT, ask, lang: "en", at: kigali("2026-11-17T10:00"), now });
    expect(r?.outcome).toBe("asked-broker");
    expect(bookViewing).not.toHaveBeenCalled();
    expect(sent[0]!.body).toContain("Still free?");
    expect(sent[0]!.body).not.toMatch(/from Mkan will come/);
  });

  it("rep mode keeps today's behaviour: the broker is asked, Mkan's person comes", async () => {
    process.env.MKAN_VIEWING_MODE = "rep";
    const r = await settleViewingTime({ by: "tenant", tenant: TENANT, ask, lang: "en", at: kigali("2026-11-17T10:00"), now });
    expect(r?.outcome).toBe("asked-broker");
    expect(bookViewing).not.toHaveBeenCalled();
    expect(sent[0]!.body).toMatch(/Osman from Mkan will come with them/);
  });
});

describe("free mode: the broker answers after the booking", () => {
  it("another time goes to the tenant (the booking stands), and their yes re-books it", async () => {
    await proposeViewingAuto(ask, kigali("2026-11-17T10:00"), TENANT, "en", now);
    sent.length = 0;
    const r = await brokerViewingReply("250720000011", "Can we do Wednesday at 11:00?", now);
    expect(r).toMatchObject({ outcome: "countered", listingId: 7 });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: "TENANT_ALERT", to: TENANT });
    expect(sent[0]!.body).toContain("Wed 18 Nov, 11:00");
    expect(sent[0]!.body).toContain("Your current time stands");
    expect(bookViewing).toHaveBeenCalledTimes(1);
    // The tenant says yes: the same viewing moves (bookViewing re-uses the open visit and deal) and the broker is told.
    const yes = await acceptOffered({ ...ask, ...(state.get("viewing-ask:250720000019") as object) } as never, TENANT, "en", now);
    expect(yes).toMatch(/Wed 18 Nov, 11:00/);
    expect(bookViewing).toHaveBeenCalledTimes(2);
    expect(bookViewing.mock.calls[1]![0]).toMatchObject({ at: kigali("2026-11-18T11:00") });
    const told = sent.filter((m) => m.kind === "BROKER_REQUEST");
    expect(told).toHaveLength(1);
    expect(told[0]!.body).toContain("Booked, thank you: Wed 18 Nov, 11:00");
    expect(marks()).toMatchObject([{ listingId: 7, at: kigali("2026-11-18T11:00").toISOString() }]);
  });

  it("a bare yes to the told message books nothing again", async () => {
    await proposeViewingAuto(ask, kigali("2026-11-17T10:00"), TENANT, "en", now);
    sent.length = 0;
    expect(await brokerViewingReply("250720000011", "1", now)).toBeNull();
    expect(await brokerViewingReply("250720000011", "yes, ok", now)).toBeNull();
    expect(bookViewing).toHaveBeenCalledTimes(1);
    expect(sent).toHaveLength(0);
  });

  it("a time outside the hours goes back to the broker as the nearest one that works", async () => {
    await proposeViewingAuto(ask, kigali("2026-11-17T10:00"), TENANT, "en", now);
    sent.length = 0;
    const r = await brokerViewingReply("250720000011", "Sunday at 10:00", now);
    expect(r?.outcome).toBe("rep-cannot");
    expect(r?.reply).toMatch(/inside our viewing hours/);
    expect(sent).toHaveLength(0);
  });

  it("'taken' cancels the visit, loses the deal and the tenant is told (the home leaves /find)", async () => {
    await proposeViewingAuto(ask, kigali("2026-11-17T10:00"), TENANT, "en", now);
    sent.length = 0;
    const r = await brokerViewingReply("250720000011", "sorry it is rented", now);
    expect(r).toMatchObject({ outcome: "taken", listingId: 7 });
    // applyAnswer is what tells every chat that asked about the home (broker.ts), this one included, and offers the next best.
    expect(applyAnswer).toHaveBeenCalledWith(7, "RENTED", "250720000011", "typed");
    expect(updateMany.mock.calls[0]![0]).toMatchObject({ where: { id: 18, outcome: "Scheduled" }, data: { outcome: "Cancelled" } });
    expect(dealUpdateMany.mock.calls[0]![0]).toMatchObject({ where: { taskId: "t1", listingId: 7 }, data: { status: "LOST" } });
    expect(dealEvent).toHaveBeenCalledWith("LOST", expect.objectContaining({ listingId: 7, taskId: "t1" }));
    expect(marks()).toHaveLength(0);
  });
});
