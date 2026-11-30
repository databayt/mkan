/**
 * The 2-digit home code of a TikTok post (lever 14, flag TIKTOK_SHORT_CODE=1; Abdout, 2026-11-30): a viewer
 * types "72", not "K6972". Pure core — the pool, how a code is given and taken back, and how a message names one.
 * tiktok-short-code.ts reads and writes it (WaState `tt-short-codes`, no schema change); home-ref.ts resolves it.
 *
 * The code is DISPLAY only. A home's identity stays refOf(r) ("K6972"): the ledger, the day's files, TikTokPost.ref
 * and every K code already out in the world keep working forever. The pool only says which live home a 2-digit
 * number means today. 90 numbers (10–99) for the homes live on the page; one is reserved when the home is
 * rendered (the card and the caption are made then), given back when the home is taken or its post is dead, and
 * after 21 days. The number freed longest ago goes out next, so a viewer who sees an old video is the least
 * likely to meet a new home under its number.
 */

export const SHORT_KEY = 'tt-short-codes';
export const SHORT_MIN = 10;
export const SHORT_MAX = 99;
/** A number stays on its home this long after the post went up. */
export const SHORT_LIVE_DAYS = 21;
/** A number reserved by a render whose post never went up is given back after this long. */
export const SHORT_UNPOSTED_DAYS = 4;
const DAY = 86_400_000;

export const shortCodeOn = (env: Record<string, string | undefined> = process.env): boolean => env.TIKTOK_SHORT_CODE === '1';

export interface ShortEntry {
  listingId: number;
  /** The home's identity (refOf): what the ledger and TikTokPost call it. */
  ref: string;
  /** When a render took the number. */
  reservedAt: string;
  /** When the post went up (TikTokPost.postedAt), read at the next sweep. */
  postedAt?: string;
  /** Set once the number is free again; kept so the least-recently-freed one goes first. */
  freedAt?: string;
}
export type ShortPool = Record<string, ShortEntry>;

export interface SweepFacts {
  /** Listings whose home is taken or whose ad or video is gone (Listing.lostAt). */
  lost?: ReadonlySet<number>;
  /** Listing → when its newest post went up. */
  posted?: ReadonlyMap<number, number>;
  /** Listings whose render was rejected or failed after the number was reserved. */
  dead?: ReadonlySet<number>;
}

const isLive = (e: ShortEntry | undefined): e is ShortEntry => !!e && !e.freedAt;

/** The pool after giving back every number whose time or home is up. */
export function sweepPool(pool: ShortPool, facts: SweepFacts = {}, now = Date.now()): ShortPool {
  const out: ShortPool = {};
  for (const [code, e] of Object.entries(pool)) {
    if (!isLive(e)) {
      out[code] = e;
      continue;
    }
    const posted = facts.posted?.get(e.listingId);
    // A post that went up after the reservation stamps the entry; one from before it belongs to an older caption.
    const postedAt = e.postedAt ?? (posted != null && posted >= Date.parse(e.reservedAt) - DAY ? new Date(posted).toISOString() : undefined);
    const next: ShortEntry = postedAt ? { ...e, postedAt } : e;
    const age = now - Date.parse(postedAt ?? e.reservedAt);
    const gone =
      facts.lost?.has(e.listingId) ||
      (!postedAt && facts.dead?.has(e.listingId)) ||
      (postedAt ? age > SHORT_LIVE_DAYS * DAY : age > SHORT_UNPOSTED_DAYS * DAY);
    out[code] = gone ? { ...next, freedAt: new Date(now).toISOString() } : next;
  }
  return out;
}

/** The live number a home already holds, or null. */
export function liveCodeOf(pool: ShortPool, listingId: number): number | null {
  for (const [code, e] of Object.entries(pool)) if (isLive(e) && e.listingId === listingId) return Number(code);
  return null;
}

/**
 * The number for a home: the one it holds, else a number nobody has used yet (lowest first — posting order), else the
 * one freed longest ago. Null when all 90 are live (about 5 posts a day for 21 days is 105): the caller falls back to
 * the K code, so a render is never blocked and a live home is never evicted.
 */
export function reserveCode(pool: ShortPool, home: { listingId: number; ref: string }, now = Date.now()): { pool: ShortPool; code: number | null } {
  const held = liveCodeOf(pool, home.listingId);
  if (held != null) return { pool, code: held };
  let pick: number | null = null;
  for (let c = SHORT_MIN; c <= SHORT_MAX && pick == null; c++) if (!pool[String(c)]) pick = c;
  if (pick == null) {
    const freed = Object.entries(pool)
      .filter(([, e]) => !isLive(e))
      .sort((a, b) => Date.parse(a[1].freedAt!) - Date.parse(b[1].freedAt!) || Number(a[0]) - Number(b[0]));
    if (freed[0]) pick = Number(freed[0][0]);
  }
  if (pick == null) return { pool, code: null };
  return { pool: { ...pool, [String(pick)]: { listingId: home.listingId, ref: home.ref, reservedAt: new Date(now).toISOString() } }, code: pick };
}

/** The live home a number means, or null (never assigned, or given back). */
export function listingOfCode(pool: ShortPool | null | undefined, code: number): ShortEntry | null {
  const e = pool?.[String(code)];
  return isLive(e) ? e : null;
}

/**
 * The home identity a LIVE caption's number names, for the readers that match our posts to homes (tt:stats, the upload
 * settle). A number is reused, so a post older than the reservation is not that home's: `at` (the post's time) must not
 * precede the reservation by more than a day and a half (a render waits for its slot).
 */
export function refOfShortCode(pool: ShortPool | null | undefined, code: number, at?: number): string | null {
  const e = pool?.[String(code)];
  if (!e) return null;
  if (at != null && at < Date.parse(e.reservedAt) - 1.5 * DAY) return null;
  return e.ref;
}

/** What the card and the caption show for a number. */
export const shortLabel = (code: number): string => `No. ${code}`;

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const digitsOf = (s: string): string => s.replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));

/**
 * The 2-digit number a message is ONLY: "72", "#72", "no 72", "No. 72", "nimero 72", "numéro 72", "رقم 72". A number inside
 * a sentence ("2 bedrooms", "72k", "need 2", "50000") is never a code, and neither is a one- or three-digit number.
 * `bare` is true for a message of only digits — the caller decides whether that answers a question the agent just asked.
 */
export function shortCodeOfText(text: string | null | undefined): { code: number; bare: boolean } | null {
  const t = digitsOf((text ?? '').normalize('NFKC'))
    .trim()
    .replace(/[.!?،؟\s]+$/u, '');
  const m = t.match(/^(#|n[o°º]\.?|nimero|n[uú]m[eé]ro|رقم)?\s*(\d{2})$/iu);
  if (!m) return null;
  const code = Number(m[2]);
  if (code < SHORT_MIN || code > SHORT_MAX) return null;
  return { code, bare: !m[1] };
}
