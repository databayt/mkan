import { beforeEach, describe, expect, it, vi } from "vitest";

import { EMPTY_REQUIREMENTS } from "@/components/agent/requirements";
import { zoneNamed } from "@/lib/geo/kigali-zones";

/** The whole path on an in-memory database: subscribe → a matched tenant → payment → receipt. */
const h = vi.hoisted(() => ({
  sends: true,
  consentAt: null as Date | null,
  sent: [] as { body: string; label: string; to: string }[],
  subs: [] as Record<string, unknown>[],
  leads: [] as { subscriptionId: string; tenantKey: string; createdAt: Date }[],
  revenue: [] as { id: string; line: string; note: string; amountRwf: number }[],
}));

const broker = { id: "broker1", name: "Test Broker", phones: ["+250700000001"], optOut: false, preferredLanguage: "EN", priceMin: 200_000, stays: ["month"] };
const withRelations = (s: Record<string, unknown>) => ({ ...s, broker, leads: h.leads.filter((l) => l.subscriptionId === s.id) });

vi.mock("@/lib/db", () => ({
  db: {
    waState: { findUnique: async () => ({ value: { on: h.sends } }) },
    brokerSubscription: {
      findMany: async ({ where }: { where: { brokerId?: unknown } }) => (where.brokerId ? [] : h.subs.map(withRelations)),
      findUnique: async () => (h.subs[0] ? withRelations(h.subs[0]) : null),
      upsert: async ({ create }: { create: Record<string, unknown> }) => {
        const row = { id: "sub1", paidUntil: null, cancelledAt: null, remindedFor: null, ...create };
        h.subs.push(row);
        return row;
      },
      update: async ({ data }: { data: Record<string, unknown> }) => Object.assign(h.subs[0]!, data),
    },
    agentTask: {
      findMany: async () => [
        { id: "task1", createdAt: new Date("2026-12-10T07:00:00Z"), requirements: { ...EMPTY_REQUIREMENTS, neighbourhood: "Remera", bedrooms: 2, maxPrice: 300_000 }, profile: { waPhone: "+250700000099" }, demand: null, brokerRequests: [{ consentAt: h.consentAt }] },
      ],
    },
    subscriptionLead: { create: async ({ data }: { data: (typeof h.leads)[number] }) => void h.leads.push(data) },
    outboundMessage: { count: async () => 0 },
    revenueEntry: {
      findFirst: async ({ where }: { where: { note: string } }) => h.revenue.find((r) => r.note === where.note) ?? null,
      create: async ({ data }: { data: { line: string; note: string; amountRwf: number } }) => {
        const row = { id: "entry000abc123", ...data };
        h.revenue.push(row);
        return row;
      },
    },
    $transaction: async (ops: Promise<unknown>[]) => Promise.all(ops),
  },
}));
vi.mock("@/components/agent/broker-sends", () => ({ brokerSendMode: async () => "gated", testPhones: async () => new Set<string>() }));
vi.mock("@/components/agent/whatsapp", () => ({
  sendMessages: async (all: (typeof h.sent)[number][]) => {
    h.sent.push(...all);
    return "queued";
  },
}));

const { subscribe, subscriptionSweep, recordPayment } = await import("@/components/agent/subscription");

const now = new Date("2026-12-10T09:00:00Z"); // 11:00 in Kigali

beforeEach(() => {
  h.sends = true;
  h.consentAt = new Date("2026-12-10T07:05:00Z");
  h.sent.length = h.subs.length = h.leads.length = h.revenue.length = 0;
});

describe("a subscriber", () => {
  it("gets a matched lead once, then a receipt for what they pay", async () => {
    await subscribe(broker.id, [zoneNamed("Remera")!.slug], now);

    expect(await subscriptionSweep(now)).toEqual({ leads: 1, reminders: 0 });
    expect(h.sent[0]).toMatchObject({ to: broker.phones[0], label: "sub-lead" });
    expect(h.sent[0]!.body).toContain("2-bedroom");
    expect(h.sent[0]!.body).not.toContain("250700000099");
    expect((await subscriptionSweep(now)).leads).toBe(0);

    const paid = await recordPayment({ brokerId: broker.id, amountRwf: 20_000, ref: "TX1", now });
    expect(paid.queued).toBe(true);
    expect(paid.receipt).toContain("RWF 20,000");
    expect(paid.receipt).toContain(paid.number);
    expect(h.revenue).toMatchObject([{ line: "SUBSCRIPTION", amountRwf: 20_000 }]);
    expect(h.sent[1]).toMatchObject({ label: "auto-sub-receipt" });
    // The free month runs to 10 January; the paid one follows it.
    expect(paid.until.toISOString().slice(0, 10)).toBe("2027-02-10");

    await expect(recordPayment({ brokerId: broker.id, amountRwf: 20_000, ref: "TX1", now })).rejects.toThrow("already recorded");
  });

  it("is not sent a tenant who never said yes to a broker", async () => {
    await subscribe(broker.id, [zoneNamed("Remera")!.slug], now);
    h.consentAt = null;
    expect((await subscriptionSweep(now)).leads).toBe(0);
    expect(h.leads).toEqual([]);
    expect(h.sent).toEqual([]);
  });

  it("is messaged nothing while the switch is off", async () => {
    await subscribe(broker.id, [zoneNamed("Remera")!.slug], now);
    h.sends = false;
    expect(await subscriptionSweep(now)).toEqual({ leads: 0, reminders: 0 });
    expect((await recordPayment({ brokerId: broker.id, amountRwf: 50_000, ref: "TX2", now })).queued).toBe(false);
    expect(h.sent).toEqual([]);
  });
});
