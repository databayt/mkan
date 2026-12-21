/** Card v6 (TIKTOK_CARD=v6, databayt/mkan#174): one still banner. Wording, fit, place and the switch. */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import type { PostRow } from '../../scripts/crm/tiktok-post-pure';
import { SAFE, cardFormat, cardStale, cardV5On, cardV6On } from '../../scripts/crm/tiktok-v2-pure';
import { loadFont, textShape } from '../../scripts/crm/tiktok-v3-text';
import { V6_BOX, V6_TYPE, boxV6, fitV6, graphV6, layoutV6, linesV6, saysCompound, typeV6 } from '../../scripts/crm/tiktok-v6-pure';

const row = (over: Partial<PostRow> = {}): PostRow => ({ id: 1, code: null, source: 'TIKTOK', priceMonth: 150_000, bedrooms: 2, bathrooms: 1, propertyType: 'Apartment', area: 'Gikondo', district: 'Kicukiro', ...over }) as PostRow;
const maxW = V6_BOX.right - V6_BOX.x - 2 * V6_TYPE.padX;

describe('wording', () => {
  it('type and area, then beds, baths and the rent in letters, on one line', () => {
    const l = linesV6(row(), 'Gikondo');
    expect(l.title).toEqual(['Apartment in Gikondo']);
    expect(l.facts).toBe('2 bed · 1 bath · RWF 150K/mo');
    expect(linesV6(row({ bedrooms: null, bathrooms: null }), 'Gikondo').facts).toBe('RWF 150K/mo');
    expect(() => linesV6(row({ priceMonth: 0 }), 'Gikondo')).toThrow(/rent/);
  });
  it('a house is a self-compound only when the ad says so', () => {
    expect(typeV6(row({ propertyType: 'Villa' }))).toBe('House');
    expect(typeV6(row({ propertyType: 'Villa', compound: true }))).toBe('Self-compound');
    expect(typeV6(row({ propertyType: 'Apartment', compound: true }))).toBe('Apartment');
    expect(typeV6(row({ propertyType: 'Rooms' }))).toBe('Room');
    expect(typeV6(row({ propertyType: 'Tinyhouse' }))).toBe('Studio');
    expect(typeV6(row({ propertyType: null }))).toBe('Home');
  });
  it("reads the ad's own words", () => {
    for (const t of ['Self compound house', 'has its own gate', 'standalone house', 'stand alone', 'inzu yigenga']) expect(saysCompound(t)).toBe(true);
    for (const t of ['shared compound', 'nice compound with parking', 'gate shared with 3 homes', '', null]) expect(saysCompound(t)).toBe(false);
  });
});

describe('fit and place', () => {
  const font = loadFont(join(__dirname, '../../scripts/crm/assets/fonts/Geist-Bold.ttf'));
  const m = (size: number, s: string): number => textShape(font, s, { size, fill: '#000' }).w;
  it('realistic homes keep the full size inside the box', () => {
    expect(fitV6(row({ bedrooms: 5, bathrooms: 5, priceMonth: 1_450_000 }), m, maxW).facts).toBe(V6_TYPE.facts);
    expect(fitV6(row({ propertyType: 'Villa', compound: true, area: 'Kimihurura', bedrooms: 12, bathrooms: 10, priceMonth: 1_250_000 }), m, maxW).w).toBeLessThanOrEqual(maxW);
  });
  it('a place too long gives way to the district', () => expect(fitV6(row({ area: 'Kimihurura Kigali Heights Extension Gasabo Rwanda' }), m, maxW).lines.place).toBe('Kicukiro'));
  it('clear of the buttons and lower than v5, every edge even', () => {
    const b = boxV6(maxW + 500, layoutV6(40, 33).h);
    expect(b.x + b.w).toBeLessThanOrEqual(SAFE.right);
    expect(b.y + b.h).toBe(V6_BOX.bottom);
    expect(b.y + b.h).toBeGreaterThan(SAFE.bottom);
    for (const n of [b.x, b.y, b.w, b.h]) expect(n % 2).toBe(0);
  });
  it('fades in once and never switches', () => expect(graphV6(boxV6(500, 168)).match(/fade=/g)).toHaveLength(1));
});

it('the switch', () => {
  expect(cardFormat({ TIKTOK_CARD: 'v6' })).toBe('v6');
  expect(cardV6On({ TIKTOK_CARD: 'v5' })).toBe(false);
  expect(cardV5On({ TIKTOK_CARD: 'v6' })).toBe(false);
  expect(cardStale({ card: { format: 'v5' } }, { TIKTOK_CARD: 'v6' })).toBe(true);
});
