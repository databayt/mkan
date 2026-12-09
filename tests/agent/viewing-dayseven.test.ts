/**
 * Day 7 after the viewing (deal.ts tookItAsks / tookItFor / recordTookIt, databayt/mkan#128): the tenant is asked once "did you
 * take it?"; their 1 / 2 closes the deal SIGNED / LOST through setDealStatus (which writes the deal-event step). Free-mode
 * viewings close with no Mkan share. The database and the sends are mocked.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Msg = { kind: string; to: string; body: string; label: string };
type Visit = { id: number; taskId: string | null; contactPhone: string | null; reminders: string[]; scheduledFor: Date; listingId: number; listing: { title: string }; deal: { id: string; status: string } | null };
const sent: Msg[] = [];
const cards: string[] = [];
let visits: Visit[] = [];
let outbound: string[] = [];
const visitUpdate = vi.hoisted(() => vi.fn(async (_a: { where: { id: number }; data: Record<string, unknown> }) => ({})));
const dealUpdate = vi.hoisted(() => vi.fn(async (a: { data: Record<string, unknown> }) => ({ id: "d1", visitId: 18, listingId: 7, brokerId: "b1", mkanShare: null, ...a.data })));
const dealEvent = vi.hoisted(() => vi.fn());
let deal: Record<string, unknown> = {};

vi.mock("@/lib/db", () => ({
  db: {
    listingVisit: {
      findMany: vi.fn(async () => visits),
      update: (a: { where: { id: number }; data: { reminders?: { push: string } } }) => {
        const v = visits.find((x) => x.id === a.where.id);
        if (v && a.data.reminders) v.reminders.push(a.data.reminders.push);
        return visitUpdate(a);
      },
    },
    outboundMessage: { findFirst: vi.fn(async ({ where }: { where: { label: string } }) => (outbound.includes(where.label) ? { id: 1 } : null)) },
    agentTask: { findUnique: vi.fn(async () => ({ locale: "en" })) },
    deal: { findUnique: vi.fn(async () => deal), update: (a: { data: Record<string, unknown> }) => dealUpdate(a), updateMany: vi.fn(async () => ({ count: 1 })) },
    listing: { update: vi.fn(async () => ({})) },
    revenueEntry: { findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})) },
    waState: { upsert: vi.fn(async () => ({})) },
  },
}));
vi.mock("@/components/agent/wa-state", () => ({ readState: async (_k: string, empty: unknown) => empty, writeState: async () => {} }));
vi.mock("@/components/agent/whatsapp", () => ({
  sendMessages: async (m: Msg[]) => {
    sent.push(...m);
    return "queued";
  },
  postSlackCard: async (t: string) => void cards.push(t),
}));
vi.mock("@/components/agent/prefer-lang", () => ({ langFor: async () => "en" }));
vi.mock("@/components/agent/deal-event", () => ({ dealEvent: (...a: unknown[]) => dealEvent(...a) }));

const { tookItAsks, tookItFor, recordTookIt, tookItLabel } = await import("@/components/agent/deal");

const kigali = (s: string) => new Date(`${s}:00+02:00`);
const now = kigali("2026-11-24T10:00"); // a Tuesday morning, inside the send window
const visit = (over: Partial<Visit> = {}): Visit => ({ id: 18, taskId: "t1", contactPhone: "+250720000019", reminders: ["24h:queued", "2h", "after"], scheduledFor: kigali("2026-11-17T10:00"), listingId: 7, listing: { title: "3-bedroom apartment in Rebero" }, deal: { id: "d1", status: "VIEWING_BOOKED" }, ...over });

beforeEach(() => {
  sent.length = 0;
  cards.length = 0;
  visits = [visit()];
  outbound = [];
  visitUpdate.mockClear();
  dealUpdate.mockClear();
  dealEvent.mockClear();
  deal = { status: "VIEWING_BOOKED", mkanShare: null, brokerCommission: null, viewingFeePaid: null, listingId: 7, taskId: "t1", tenantPhone: "+250720000019", tenantName: null, rentMonthly: null, broker: null, listing: { title: "x" } };
  delete process.env.MKAN_VIEWING_MODE;
});

describe("the day-7 ask", () => {
  it("asks once: the tenant is asked whether they took it, and the visit is marked at queue time", async () => {
    expect(await tookItAsks(now)).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: "TENANT_ALERT", to: "+250720000019", label: tookItLabel(18) });
    expect(sent[0]!.body).toMatch(/did you (end up )?tak(e|ing)/i);
    expect(visits[0]!.reminders).toContain("day7:queued");
    // The hourly pass again: the mark and the label both say it went.
    expect(await tookItAsks(now)).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it("never twice for one label, never at night, never for a closed deal", async () => {
    outbound = [tookItLabel(18)];
    expect(await tookItAsks(now)).toBe(0);
    outbound = [];
    expect(await tookItAsks(kigali("2026-11-24T23:30"))).toBe(0);
    visits = [visit({ deal: { id: "d1", status: "LOST" } })];
    expect(await tookItAsks(now)).toBe(0);
    visits = [visit({ deal: { id: "d1", status: "SIGNED" } })];
    expect(await tookItAsks(now)).toBe(0);
    expect(sent).toHaveLength(0);
  });
});

describe("the tenant's answer", () => {
  it("is read only after the ask went out, and only while the deal is open", async () => {
    expect(await tookItFor("+250720000019", now)).toBeNull();
    await tookItAsks(now);
    expect(await tookItFor("+250720000019", now)).toMatchObject({ id: 18, listingId: 7 });
    visits[0]!.deal = { id: "d1", status: "PAID" };
    expect(await tookItFor("+250720000019", now)).toBeNull();
  });

  it("'took it' closes the deal SIGNED with no Mkan share in free mode, and records the answer", async () => {
    await tookItAsks(now);
    const v = (await tookItFor("+250720000019", now))!;
    const reply = await recordTookIt(v, true, "+250720000019", "en");
    expect(reply).toMatch(/Congratulations/);
    expect(dealUpdate.mock.calls[0]![0].data).toMatchObject({ status: "SIGNED" });
    expect(dealEvent).toHaveBeenCalledWith("SIGNED", expect.objectContaining({ listingId: 7, dealId: "d1" }));
    expect(visits[0]!.reminders).toContain("day7:answered");
    expect(await tookItFor("+250720000019", now)).toBeNull();
  });

  it("'did not take it' closes the deal LOST", async () => {
    await tookItAsks(now);
    const v = (await tookItFor("+250720000019", now))!;
    const reply = await recordTookIt(v, false, "+250720000019", "en");
    expect(reply).toMatch(/look for another/);
    expect(dealUpdate.mock.calls[0]![0].data).toMatchObject({ status: "LOST" });
    expect(dealEvent).toHaveBeenCalledWith("LOST", expect.objectContaining({ listingId: 7 }));
  });
});
