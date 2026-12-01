/**
 * Whose word still counts — what a broker's answer is worth, and for how long (2026-12-01).
 *
 * K6972 was answered "rented" on 23 Nov and still offered to three more tenants and booked on 27 Nov, and one
 * was told "its broker confirmed it is still free". A home is "confirmed" only by an AVAILABLE answer from the
 * last 48 hours (any chat); a home any broker called RENTED in the last 14 days is taken, in every chat and tool.
 * Pure: the rows come from broker.ts `brokerVerdicts`.
 */

export const FRESH_CONFIRM_MS = 48 * 3_600_000;
export const TAKEN_WINDOW_MS = 14 * 86_400_000;

export interface AnswerRow {
  listingId: number;
  status: string;
  respondedAt: Date | null;
}

export interface Verdicts {
  /** Homes with an AVAILABLE answer from the last 48 h and no later "rented". */
  fresh: Set<number>;
  /** Homes with a RENTED answer from the last 14 days and no later "available". */
  taken: Set<number>;
}

export function verdictsOf(rows: readonly AnswerRow[], now: Date = new Date()): Verdicts {
  const t = now.getTime();
  const lastAvailable = new Map<number, number>();
  const lastRented = new Map<number, number>();
  for (const r of rows) {
    if (!r.respondedAt) continue;
    const at = r.respondedAt.getTime();
    const into = r.status === "AVAILABLE" ? lastAvailable : r.status === "RENTED" ? lastRented : null;
    if (into && at > (into.get(r.listingId) ?? 0)) into.set(r.listingId, at);
  }
  const fresh = new Set<number>();
  const taken = new Set<number>();
  for (const [id, at] of lastRented) {
    if (t - at <= TAKEN_WINDOW_MS && at >= (lastAvailable.get(id) ?? 0)) taken.add(id);
  }
  for (const [id, at] of lastAvailable) {
    if (t - at <= FRESH_CONFIRM_MS && !taken.has(id) && at >= (lastRented.get(id) ?? 0)) fresh.add(id);
  }
  return { fresh, taken };
}

/** A shortlist item as the verdicts see it: a stale "confirmed" is only unconfirmed, a taken home is rented. */
export function withVerdicts<T extends { id: number; availability: string }>(item: T, v: Verdicts): T {
  if (v.taken.has(item.id)) return item.availability === "rented" ? item : ({ ...item, availability: "rented" } as T);
  if (item.availability === "confirmed" && !v.fresh.has(item.id)) return { ...item, availability: "unconfirmed" } as T;
  return item;
}
