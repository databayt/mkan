/**
 * The 2-digit home code's store (lever 14, flag TIKTOK_SHORT_CODE=1): WaState `tt-short-codes`, one JSON value, no
 * schema change. The rules are in tiktok-short-code-pure.ts. Several Mac processes render at once (the slot, the
 * retry, a hand render), so a write takes a short lease: two renders can never be given the same number.
 */
import { SHORT_KEY, liveCodeOf, reserveCode, sweepPool, type ShortPool, type SweepFacts } from './tiktok-short-code-pure';

const LEASE_KEY = `${SHORT_KEY}:lease`;

async function stores() {
  const { db } = await import('../../src/lib/db');
  const wa = await import('../../src/components/agent/wa-state');
  return { db, wa };
}

/** The pool as stored (empty when nothing was ever reserved). */
export async function loadPool(): Promise<ShortPool> {
  const { wa } = await stores();
  return wa.readState<ShortPool>(SHORT_KEY, {});
}

/** What the sweep needs to know about the homes in the pool: taken, posted, or dead. */
async function factsFor(pool: ShortPool): Promise<SweepFacts> {
  const { db } = await stores();
  const live = Object.values(pool).filter((e) => !e.freedAt);
  const ids = [...new Set(live.map((e) => e.listingId))];
  if (!ids.length) return {};
  const [lost, posts] = await Promise.all([
    db.listing.findMany({ where: { id: { in: ids }, lostAt: { not: null } }, select: { id: true } }),
    db.tikTokPost.findMany({ where: { listingId: { in: ids }, status: { in: ['POSTED', 'REJECTED', 'FAILED'] } }, select: { listingId: true, status: true, postedAt: true, pickedAt: true } }),
  ]);
  const posted = new Map<number, number>();
  const deadAt = new Map<number, number>();
  for (const p of posts) {
    if (p.status === 'POSTED' && p.postedAt) posted.set(p.listingId, Math.max(posted.get(p.listingId) ?? 0, p.postedAt.getTime()));
    else if (p.status !== 'POSTED') deadAt.set(p.listingId, Math.max(deadAt.get(p.listingId) ?? 0, p.pickedAt.getTime()));
  }
  // Dead only when the rejection came after the number was reserved (an older failure is another attempt's).
  const dead = new Set(live.filter((e) => (deadAt.get(e.listingId) ?? 0) >= Date.parse(e.reservedAt) - 3_600_000).map((e) => e.listingId));
  return { lost: new Set(lost.map((l) => l.id)), posted, dead };
}

/**
 * The 2-digit number for this home's render. `persist` false (a preview, --id, --dry) works on a copy and writes
 * nothing. Null when all 90 are live or the store cannot be reached: the card and caption then keep the K code.
 */
export async function shortCodeFor(home: { id: number; code: string | null }, opts: { persist: boolean; now?: number }): Promise<number | null> {
  const ref = home.code?.trim() || `K${home.id}`;
  const now = opts.now ?? Date.now();
  const { wa } = await stores();
  if (!opts.persist) {
    const pool = await loadPool();
    const held = liveCodeOf(pool, home.id);
    if (held != null) return held;
    return reserveCode(sweepPool(pool, await factsFor(pool), now), { listingId: home.id, ref }, now).code;
  }
  const owner = await wa.takeLease(LEASE_KEY, 30_000);
  if (!owner) throw new Error('another render holds the short-code lease');
  try {
    const pool = await loadPool();
    const swept = sweepPool(pool, await factsFor(pool), now);
    const r = reserveCode(swept, { listingId: home.id, ref }, now);
    await wa.writeState(SHORT_KEY, r.pool);
    return r.code;
  } finally {
    await wa.releaseLease(LEASE_KEY, owner);
  }
}
