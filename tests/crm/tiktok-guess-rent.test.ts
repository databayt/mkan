/** Lever 14 — "Guess the rent" rules and words (scripts/crm/tiktok-guess-rent-pure.ts). Fixtures are made up. */
import { describe, expect, it } from 'vitest';

import { GUESS_PER_WEEK, guessCaption, guessEligible, guessRentOn, guessSlotFree, revealCaption } from '../../scripts/crm/tiktok-guess-rent-pure';

const H = 3_600_000;
const NOW = Date.parse('2026-12-16T08:00:00Z');
const home = (over = {}) => ({ ref: 'K7001', area: 'Gikondo', bedrooms: 2, priceMonth: 150000, confirmedFreeAt: NOW - 10 * H, ...over });

describe('guessEligible', () => {
  it('keeps a home a broker confirmed free in the last 72 h and drops the rest', () => {
    const ok = home();
    const edge = home({ ref: 'K2', confirmedFreeAt: NOW - 72 * H });
    const stale = home({ ref: 'K3', confirmedFreeAt: NOW - 73 * H });
    const never = home({ ref: 'K4', confirmedFreeAt: null });
    const noPrice = home({ ref: 'K5', priceMonth: null });
    const future = home({ ref: 'K6', confirmedFreeAt: NOW + H });
    expect(guessEligible([ok, edge, stale, never, noPrice, future], NOW).map((h) => h.ref)).toEqual(['K7001', 'K2']);
  });
});

describe('guessSlotFree', () => {
  it('allows two a week', () => {
    expect(GUESS_PER_WEEK).toBe(2);
    expect(guessSlotFree([NOW - 24 * H], NOW)).toBe(true);
    expect(guessSlotFree([NOW - 24 * H, NOW - 48 * H], NOW)).toBe(false);
    expect(guessSlotFree([NOW - 24 * H, NOW - 8 * 24 * H], NOW)).toBe(true);
  });
});

describe('the captions', () => {
  it('asks without the price, and says where to write', () => {
    const c = guessCaption(home(), '+250 000 000 000');
    expect(c).toContain('What is the rent?');
    expect(c).toContain('2-bedroom home in Gikondo');
    expect(c).toContain('send "K7001"');
    expect(c).not.toMatch(/150,?000|150k/);
  });
  it('reveals the real ask and the area as a range, never "worth"', () => {
    const c = revealCaption(home(), { low: 90000, high: 190000, n: 10 });
    expect(c).toContain('The rent: RWF 150,000 a month.');
    expect(c).toContain('Similar homes in Gikondo rent 90k-190k, 10 homes.');
    expect(c).not.toMatch(/worth/i);
  });
  it('leaves the range out when too few homes stand behind it', () => {
    expect(revealCaption(home(), { low: 90000, high: 190000, n: 3 })).not.toContain('Similar homes');
    expect(revealCaption(home(), null)).not.toContain('Similar homes');
  });
});

describe('guessRentOn', () => {
  it('is off unless TIKTOK_GUESS_RENT=1', () => {
    expect(guessRentOn({})).toBe(false);
    expect(guessRentOn({ TIKTOK_GUESS_RENT: '1' })).toBe(true);
  });
});
