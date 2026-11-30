/**
 * The 2-digit code in the chat (lever 14): a message that is only a number resolves to the live home that holds it
 * (src/components/agent/home-ref.ts homeForShortCode). The database is stubbed; the pool rules are tested in
 * tests/crm/tiktok-short-code.test.ts. Wiring it into whatsapp-chat.ts is a separate change.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ db: { waState: { findUnique: vi.fn() }, listing: { findUnique: vi.fn() } } }));
vi.mock("@/lib/db", () => ({ db: h.db }));

import { homeForShortCode } from "@/components/agent/home-ref";
import { reserveCode, sweepPool } from "../../scripts/crm/tiktok-short-code-pure";

const T0 = Date.parse("2026-12-01T08:00:00Z");
const listing = (id: number, over: Record<string, unknown> = {}) => ({ id, bedrooms: 2, priceMonth: 300_000, lostAt: null, location: { state: "Gasabo" }, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  const pool = reserveCode(reserveCode({}, { listingId: 6972, ref: "K6972" }, T0).pool, { listingId: 7001, ref: "K7001" }, T0).pool; // 10 → 6972, 11 → 7001
  h.db.waState.findUnique.mockResolvedValue({ value: sweepPool(pool, { lost: new Set([7001]) }, T0 + 1000) });
  h.db.listing.findUnique.mockImplementation(async ({ where }: { where: { id: number } }) => listing(where.id));
});

describe("homeForShortCode", () => {
  it.each(["10", "#10", "no 10", "No. 10", "nimero 10", "numéro 10", "رقم 10"])("%s is the home that holds 10", async (t) => {
    const home = await homeForShortCode(t);
    expect(home?.id).toBe(6972);
    expect(home?.filters).toMatchObject({ stay: "long", bedrooms: 2, maxPrice: 345_000 });
  });

  it("is never a code inside a sentence, or a number nobody holds, or one given back", async () => {
    for (const t of ["2 bedrooms", "10k", "need 10", "hello"]) expect(await homeForShortCode(t), t).toBeNull();
    expect(await homeForShortCode("55")).toBeNull(); // never assigned
    expect(await homeForShortCode("11")).toBeNull(); // its home was taken: the number was given back
    expect(h.db.listing.findUnique).not.toHaveBeenCalled();
  });

  it("a bare number answering the agent's question is the answer, unless it is marked as a code", async () => {
    expect(await homeForShortCode("10", { answering: true })).toBeNull();
    expect((await homeForShortCode("#10", { answering: true }))?.id).toBe(6972);
    expect((await homeForShortCode("no 10", { answering: true }))?.id).toBe(6972);
  });

  it("an empty or unreadable pool resolves nothing, and a failed read is not an error", async () => {
    h.db.waState.findUnique.mockResolvedValueOnce(null);
    expect(await homeForShortCode("10")).toBeNull();
    h.db.waState.findUnique.mockRejectedValueOnce(new Error("db down"));
    expect(await homeForShortCode("10")).toBeNull();
  });
});
