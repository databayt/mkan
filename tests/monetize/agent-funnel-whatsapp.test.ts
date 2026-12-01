import { describe, expect, it, vi } from "vitest";

import { agentFunnel, slotEventTasks } from "@/lib/monetize/agent-funnel";

/** A db whose every count is zero, but for the rows a test hands it. */
function fakeDb(o: { proposedTasks?: string[]; offeredTasks?: string[]; events?: { taskId: string; payload: object }[]; deals?: { introducedAt: Date | null; taskId: string | null }[]; requests?: object[] }) {
  return {
    agentEvent: {
      findMany: vi.fn(async (a: { where: { kind: string } }) => (a.where.kind === "viewing_proposed"
          ? [
              ...(o.proposedTasks ?? []).map((taskId) => ({ taskId, payload: { tool: "book_viewing", listingId: 1, at: "2026-12-02T07:00:00.000Z" } })),
              ...(o.offeredTasks ?? []).map((taskId) => ({ taskId, payload: { tool: "offer_viewing_slots", listingId: 1, slots: ["Tue 09:00", "Wed 09:00"] } })),
              ...(o.events ?? []),
            ]
          : [])),
      count: vi.fn(async () => 0),
    },
    apiSpend: { findMany: vi.fn(async () => []) },
    brokerRequest: { findMany: vi.fn(async () => o.requests ?? []) },
    tenantRequest: { count: vi.fn(async () => 0) },
    outboundMessage: { count: vi.fn(async () => 0) },
    deal: { findMany: vi.fn(async () => o.deals ?? []) },
    $queryRaw: vi.fn(async () => [{ n: 0 }]),
  } as never;
}

describe("agentFunnel on the WhatsApp path", () => {
  it("counts slots named in chat and the deals that followed, with no broker request at all", async () => {
    const f = await agentFunnel(fakeDb({ proposedTasks: ["a", "b"], deals: [{ introducedAt: new Date(), taskId: "a" }, { introducedAt: null, taskId: "b" }] }));
    expect(f.proposed).toBe(2);
    expect(f.intros).toBe(1);
    expect(f.slotChosen).toBe(2);
    expect(f.booked).toBe(2);
  });
  it("does not add the broker path and the WhatsApp path twice", async () => {
    const f = await agentFunnel(fakeDb({ proposedTasks: ["a"], requests: [{ status: "AVAILABLE", respondedAt: new Date(), chosenSlot: new Date(), visitId: 7 }], deals: [{ introducedAt: null, taskId: "a" }] }));
    expect(f.slotChosen).toBe(1);
    expect(f.booked).toBe(1);
  });
  it("stays zero when nothing happened", async () => {
    const f = await agentFunnel(fakeDb({}));
    expect([f.offered, f.proposed, f.intros, f.slotChosen, f.booked]).toEqual([0, 0, 0, 0, 0]);
  });
  it("an offered slot is not a chosen one (offer_viewing_slots also logs viewing_proposed)", async () => {
    const f = await agentFunnel(fakeDb({ offeredTasks: ["a", "b", "c"], proposedTasks: ["b"] }));
    expect(f.offered).toBe(3);
    expect(f.proposed).toBe(1);
    expect(f.slotChosen).toBe(1);
  });
  it("tells the two tools apart: book_viewing or an `at` is a pick; a bare tool-less row with no time is neither", () => {
    expect(
      slotEventTasks([
        { taskId: "a", payload: { tool: "offer_viewing_slots", slots: [] } },
        { taskId: "a", payload: { tool: "book_viewing", at: "x" } },
        { taskId: "b", payload: { at: "2026-12-01T07:00:00Z" } },
        { taskId: "c", payload: {} },
        { taskId: "d", payload: null },
      ]),
    ).toEqual({ offered: 1, picked: 2 });
  });
});
