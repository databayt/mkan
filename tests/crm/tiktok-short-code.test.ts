/**
 * Lever 14 — the 2-digit home code (scripts/crm/tiktok-short-code-pure.ts): the pool (reserve, sweep, reuse), and the
 * one thing a message must be to name a code. Fixtures are made up.
 */
import { describe, expect, it } from 'vitest';

import { SHORT_LIVE_DAYS, SHORT_UNPOSTED_DAYS, liveCodeOf, listingOfCode, refOfShortCode, reserveCode, shortCodeOfText, shortCodeOn, shortLabel, sweepPool, type ShortPool } from '../../scripts/crm/tiktok-short-code-pure';

const DAY = 86_400_000;
const T0 = Date.parse('2026-12-01T08:00:00Z');
const home = (id: number) => ({ listingId: id, ref: `K${id}` });

describe('reserveCode', () => {
  it('gives 10, 11, 12 … in posting order and the same number again to the same home', () => {
    let pool: ShortPool = {};
    const got: (number | null)[] = [];
    for (const id of [7001, 7002, 7003]) {
      const r = reserveCode(pool, home(id), T0);
      pool = r.pool;
      got.push(r.code);
    }
    expect(got).toEqual([10, 11, 12]);
    expect(reserveCode(pool, home(7002), T0 + 1000).code).toBe(11);
    expect(Object.keys(pool)).toHaveLength(3);
  });

  it('reuses the number freed longest ago once all 90 have been used', () => {
    let pool: ShortPool = {};
    for (let i = 0; i < 90; i++) pool = reserveCode(pool, home(8000 + i), T0).pool;
    expect(Object.keys(pool)).toHaveLength(90);
    expect(reserveCode(pool, home(9999), T0).code).toBeNull(); // all live: fall back to the K code, never evict
    pool = {
      ...pool,
      '40': { ...pool['40']!, freedAt: new Date(T0 - 5 * DAY).toISOString() },
      '25': { ...pool['25']!, freedAt: new Date(T0 - 9 * DAY).toISOString() },
      '77': { ...pool['77']!, freedAt: new Date(T0 - 1 * DAY).toISOString() },
    };
    const r = reserveCode(pool, home(9999), T0);
    expect(r.code).toBe(25);
    expect(r.pool['25']).toMatchObject({ listingId: 9999, ref: 'K9999' });
    expect(r.pool['25']!.freedAt).toBeUndefined();
    expect(reserveCode(r.pool, home(9998), T0).code).toBe(40);
  });

  it('keeps the home identity beside the number', () => {
    const r = reserveCode({}, { listingId: 12, ref: '0005-01' }, T0);
    expect(r.pool['10']!.ref).toBe('0005-01');
  });
});

describe('sweepPool', () => {
  const base = (): ShortPool => reserveCode(reserveCode({}, home(1), T0).pool, home(2), T0).pool;

  it('frees a home that was taken', () => {
    const p = sweepPool(base(), { lost: new Set([2]) }, T0 + DAY);
    expect(listingOfCode(p, 10)).not.toBeNull();
    expect(listingOfCode(p, 11)).toBeNull();
    expect(p['11']!.freedAt).toBe(new Date(T0 + DAY).toISOString());
  });

  it('frees a number 21 days after the post went up, not before', () => {
    const posted = new Map([[1, T0 + DAY]]);
    expect(listingOfCode(sweepPool(base(), { posted }, T0 + DAY + (SHORT_LIVE_DAYS - 1) * DAY), 10)).not.toBeNull();
    expect(listingOfCode(sweepPool(base(), { posted }, T0 + DAY + (SHORT_LIVE_DAYS + 1) * DAY), 10)).toBeNull();
  });

  it('gives back a number whose render never posted, or died', () => {
    expect(listingOfCode(sweepPool(base(), {}, T0 + (SHORT_UNPOSTED_DAYS - 1) * DAY), 10)).not.toBeNull();
    expect(listingOfCode(sweepPool(base(), {}, T0 + (SHORT_UNPOSTED_DAYS + 1) * DAY), 10)).toBeNull();
    expect(listingOfCode(sweepPool(base(), { dead: new Set([1]) }, T0 + 1000), 10)).toBeNull();
  });

  it('does not take a dead render for a posted home, and ignores a post older than the reservation', () => {
    expect(listingOfCode(sweepPool(base(), { dead: new Set([1]), posted: new Map([[1, T0 + DAY]]) }, T0 + 2 * DAY), 10)).not.toBeNull();
    const old = new Map([[1, T0 - 30 * DAY]]);
    expect(sweepPool(base(), { posted: old }, T0 + DAY)['10']!.postedAt).toBeUndefined();
  });

  it('never un-frees a freed number and leaves live ones as they were', () => {
    const p = sweepPool(base(), { lost: new Set([1]) }, T0 + DAY);
    const again = sweepPool(p, {}, T0 + 3 * DAY);
    expect(again['10']!.freedAt).toBe(p['10']!.freedAt);
    expect(liveCodeOf(again, 1)).toBeNull();
    expect(liveCodeOf(again, 2)).toBe(11);
  });
});

describe('refOfShortCode (the caption readers)', () => {
  const pool = reserveCode({}, home(6972), T0).pool;
  it('names the home, even after it was freed, for a post made since the reservation', () => {
    expect(refOfShortCode(pool, 10, T0 + 3_600_000)).toBe('K6972');
    expect(refOfShortCode(sweepPool(pool, { lost: new Set([6972]) }, T0 + DAY), 10, T0 + 3_600_000)).toBe('K6972');
  });
  it('does not name it for a post that predates the reservation, or an unknown number', () => {
    expect(refOfShortCode(pool, 10, T0 - 10 * DAY)).toBeNull();
    expect(refOfShortCode(pool, 55, T0)).toBeNull();
    expect(refOfShortCode(null, 10, T0)).toBeNull();
  });
});

describe('shortCodeOfText', () => {
  it.each(['72', '#72', 'no 72', 'No. 72', 'No.72', 'nimero 72', 'Numéro 72', 'numero 72', 'N° 72', 'رقم 72', 'رقم ٧٢', '٧٢', ' 72 ', '#72!', 'no 72.'])('%s is the code 72', (t) => {
    expect(shortCodeOfText(t)?.code).toBe(72);
  });
  it.each(['2 bedrooms', '72k', 'need 2', '72 please', 'is 72 available', 'K72', '5', '9', '100', '50000', 'budget 72', '72 72', 'no 7', 'hello', '', null, undefined])('%s is not a code', (t) => {
    expect(shortCodeOfText(t as string)).toBeNull();
  });
  it('says whether it was only digits (an answer to a question may be)', () => {
    expect(shortCodeOfText('72')?.bare).toBe(true);
    expect(shortCodeOfText('#72')?.bare).toBe(false);
    expect(shortCodeOfText('no 72')?.bare).toBe(false);
  });
  it('rejects 0x and 1x only below the pool range', () => {
    expect(shortCodeOfText('09')).toBeNull();
    expect(shortCodeOfText('10')?.code).toBe(10);
    expect(shortCodeOfText('99')?.code).toBe(99);
  });
});

describe('the flag and the label', () => {
  it('is off unless TIKTOK_SHORT_CODE=1, read each time', () => {
    expect(shortCodeOn({})).toBe(false);
    expect(shortCodeOn({ TIKTOK_SHORT_CODE: '0' })).toBe(false);
    expect(shortCodeOn({ TIKTOK_SHORT_CODE: '1' })).toBe(true);
    expect(shortLabel(72)).toBe('No. 72');
  });
});
