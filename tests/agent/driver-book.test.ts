// @vitest-environment node
/**
 * 2026-12-10: tenants said "yes" to a viewing time and were told "I can't reach the broker" — book_viewing runs inside
 * the chat's own turn, so the broker ask waited on that turn and gave up as busy. No database, no network.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const task = { status: "RUNNING" };
const seen: string[] = [];

vi.mock("@/lib/db", () => ({
  db: {
    agentTask: {
      updateMany: vi.fn(async ({ where, data }: { where: { status: string }; data: { status: string } }) => {
        if (task.status === where.status) task.status = data.status;
        return { count: 1 };
      }),
    },
  },
}));
vi.mock("@/components/agent/deal", () => ({
  readViewingAsk: vi.fn(async () => null),
  openViewingAsk: vi.fn(),
  proposeViewing: vi.fn(async () => {
    seen.push(task.status);
    return "We're asking the broker.";
  }),
}));
vi.mock("@/components/agent/broker", () => ({ brokerVerdicts: vi.fn(async () => ({ fresh: new Set(), taken: new Set() })) }));
vi.mock("@/components/agent/availability", () => ({}));
vi.mock("@/components/agent/demand", () => ({}));
vi.mock("@/components/agent/viewing-loop", () => ({}));
vi.mock("@/components/agent/task-view", () => ({}));
vi.mock("@/components/agent/run", () => ({}));
vi.mock("@/components/agent/search", () => ({}));
vi.mock("@/components/agent/append", () => ({}));
vi.mock("@/components/agent/profile", () => ({}));
vi.mock("../../scripts/crm/public-links", () => ({ publicAppUrl: () => "https://www.mkan.sd" }));

const { bookTool } = await import("@/components/agent/driver");

const turn = (at: Date) =>
  ({
    taskId: "t1",
    phone: "+250700000000",
    lang: "en",
    earlier: [],
    shown: [{ id: 7109, title: "4 bedroom house", availability: "unconfirmed" }],
    pool: new Map(),
    taken: new Set(),
    fresh: new Set(),
    offered: null,
    lastOffered: { id: 7109, at: [at.toISOString()] },
    events: [],
  }) as unknown as Parameters<typeof bookTool>[0];

describe("book_viewing inside a running turn", () => {
  beforeEach(() => {
    task.status = "RUNNING";
    seen.length = 0;
  });

  it("releases the turn before the time is settled, so the broker can be asked", async () => {
    const res = await bookTool(turn(new Date(Date.now() + 86_400_000)), { home_number: 1, slot_index: 1 });
    expect(seen).toEqual(["DONE"]);
    expect(res).toMatchObject({ tenant_message: "We're asking the broker." });
  });

  it("does not take a slot that has already passed", async () => {
    const res = await bookTool(turn(new Date(Date.now() - 30 * 60_000)), { home_number: 1, slot_index: 1 });
    expect(res).toMatchObject({ error: expect.stringContaining("passed") });
    expect(seen).toEqual([]);
  });
});
