/**
 * Both sides hear of a booked viewing 24 h and 2 h before (2027-01-01: the broker got no reminder at all, and none
 * of three bookings had an exact place). Database and sends are mocked.
 */
delete process.env.MKAN_VIEWING_MODE; // the default: free
import { beforeEach, describe, expect, it, vi } from "vitest";

type Msg = { kind: string; to: string; body: string; label: string };
const sent: Msg[] = [];
const marks: string[] = [];
let visits: Record<string, unknown>[] = [];
let optOut = false;
let spot: { kind: "place" | "area"; text: string } | null = null;

vi.mock("@/lib/db", () => ({
  db: {
    listingVisit: {
      // The second query is the day-7 ask: nothing is that old here.
      findMany: vi.fn(async ({ where }: { where: { outcome: unknown } }) => (where.outcome === "Scheduled" ? visits : [])),
      update: vi.fn(async ({ data }: { data: { reminders: { push: string } } }) => {
        marks.push(data.reminders.push);
        return {};
      }),
    },
    agentTask: { findUnique: vi.fn(async () => ({ locale: "en" })) },
    brokerRequest: { findFirst: vi.fn(async () => ({ broker: { phoneNumber: "+250720000011" } })) },
    broker: { findUnique: vi.fn(async () => ({ preferredLanguage: "EN", optOut, phones: [] })) },
    outboundMessage: { count: vi.fn(async ({ where }: { where: { label: string } }) => sent.filter((m) => m.label === where.label).length) },
    waState: { findUnique: vi.fn(async () => null) },
  },
}));
vi.mock("@/components/agent/whatsapp", () => ({
  postSlackCard: vi.fn(async () => {}),
  sendMessages: vi.fn(async (messages: Msg[]) => {
    sent.push(...messages);
    return "queued";
  }),
}));
vi.mock("@/components/agent/wa-state", () => ({ readState: vi.fn(async (_k: string, fallback: unknown) => fallback), writeState: vi.fn(async () => {}) }));
vi.mock("@/components/agent/prefer-lang", () => ({ langFor: vi.fn(async () => "en") }));
vi.mock("@/components/agent/notice", () => ({ tenantNotice: vi.fn(async (kind: string) => kind), sentLinesFor: vi.fn(async () => []) }));
vi.mock("@/components/agent/home-spot", () => ({ homeSpot: vi.fn(async () => spot), isExact: (s: { kind: string } | null) => s?.kind === "place" }));

import { viewingReminders } from "@/components/agent/deal";

// Kigali is UTC+2: 10:00 there.
const AT = new Date("2027-01-02T08:00:00Z");
const hoursBefore = (h: number) => new Date(AT.getTime() - h * 3_600_000);
const visit = (extra: Record<string, unknown> = {}) => ({ id: 59, listingId: 7643, scheduledFor: AT, contactPhone: "+250720000019", reminders: [] as string[], repName: null, meetingPoint: null, taskId: "t1", brokerId: "b1", createdAt: hoursBefore(48), listing: { title: "1-room rental in Gisozi", lostAt: null }, ...extra });
const toBroker = () => sent.filter((m) => m.kind === "BROKER_REQUEST");

beforeEach(() => {
  sent.length = 0;
  marks.length = 0;
  visits = [visit()];
  optOut = false;
  spot = null;
});

describe("the broker's reminder", () => {
  it("goes 24 h and 2 h before, one message, asking for the place while there is none", async () => {
    await viewingReminders(hoursBefore(24));
    await viewingReminders(hoursBefore(2));
    expect(toBroker().map((m) => m.label)).toEqual([expect.stringMatching(/^auto-viewing-remind-24h:\d+:v59$/), expect.stringMatching(/^auto-viewing-remind-2h:\d+:v59$/)]);
    for (const m of toBroker()) {
      expect(m.to).toBe("+250720000011");
      expect(m.body).toContain("Sat 2 Jan, 10:00");
      expect(m.body).toContain("send the house's location");
      expect(m.body).toContain("+250720000019");
    }
  });
  it("restates the place once the broker has given it", async () => {
    spot = { kind: "place", text: "Simba Gisozi" };
    await viewingReminders(hoursBefore(24));
    expect(toBroker()[0]!.body).toContain("Meeting at: Simba Gisozi.");
    expect(toBroker()[0]!.body).not.toContain("send the house's location");
  });
  it("is not sent on top of a booking made within 3 h, nor to a broker who opted out", async () => {
    visits = [visit({ createdAt: hoursBefore(25) })];
    await viewingReminders(hoursBefore(24));
    optOut = true;
    visits = [visit()];
    await viewingReminders(hoursBefore(24));
    expect(toBroker()).toEqual([]);
  });
});

describe("the tenant's reminder", () => {
  it("names the place 24 h and 2 h before, once it is known", async () => {
    spot = { kind: "place", text: "Simba Gisozi" };
    await viewingReminders(hoursBefore(24));
    await viewingReminders(hoursBefore(2));
    expect(sent.filter((m) => m.to === "+250720000019").map((m) => m.body)).toEqual(["reminderDay\nMeeting place: Simba Gisozi", "reminder2h\nMeeting place: Simba Gisozi"]);
  });
});

describe("quiet hours", () => {
  it("queues no 24 h reminder at night and marks nothing, so the morning pass sends it", async () => {
    await viewingReminders(new Date("2027-01-01T20:00:00Z")); // 22:00 in Kigali, 12 h before
    expect(sent).toEqual([]);
    expect(marks).toEqual([]);
  });
});
