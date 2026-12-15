/**
 * A broker's "rented" takes the home off the site in the same pass (2026-12-01): K6972 was answered RENTED on 23 Nov
 * and stayed published until the 27 Nov gate run, offered to three more tenants and booked meanwhile.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const listingUpdate = vi.fn(async (..._a: unknown[]) => ({}));
const listingUpdateMany = vi.fn(async (..._a: unknown[]) => ({ count: 1 }));
vi.mock("@/lib/db", () => ({
  db: {
    brokerRequest: { updateMany: vi.fn(async () => ({ count: 1 })), findMany: vi.fn(async () => []), findFirst: vi.fn(async () => null) },
    agentTask: { findMany: vi.fn(async () => []), update: vi.fn(async () => ({})) },
    listing: { update: (...a: unknown[]) => listingUpdate(...a), updateMany: (...a: unknown[]) => listingUpdateMany(...a) },
    listingVisit: { findMany: vi.fn(async () => []) },
    $executeRaw: vi.fn(async () => 0),
  },
}));

const { applyAnswer } = await import("@/components/agent/broker");

beforeEach(() => {
  listingUpdate.mockClear();
  listingUpdateMany.mockClear();
});

describe("applyAnswer RENTED", () => {
  it("sets lostAt and unpublishes a broker-sourced home at once", async () => {
    await applyAnswer(6972, "RENTED", "+250788000000", "typed");
    expect(listingUpdate).toHaveBeenCalledWith({ where: { id: 6972 }, data: expect.objectContaining({ lostReason: "RENTED", lostAt: expect.any(Date) }) });
    expect(listingUpdateMany).toHaveBeenCalledWith({ where: { id: 6972, isPublished: true, source: { in: ["TIKTOK", "FACEBOOK", "WEB"] } }, data: { isPublished: false } });
  });

  it("a yes unpublishes nothing", async () => {
    await applyAnswer(6972, "AVAILABLE", "+250788000000", "typed");
    expect(listingUpdateMany).not.toHaveBeenCalled();
  });
});
