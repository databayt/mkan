/**
 * Lever 12 (card v3), 13 (tags v3) and the flag discipline around them: every new lever is OFF by default, so with
 * no flag in the environment the v2 graph and caption are exactly what they were. The company line is the one exception:
 * it is on the card unless TIKTOK_COMPANY_LINE=0. Fixtures are made up.
 */
import { describe, expect, it } from 'vitest';

import { FOLLOW_ASK_V2, captionMarks, captionV2, followAskOn, refInText, tagsV3, tagsV3On, type PostRow } from '../../scripts/crm/tiktok-post-pure';
import { reserveCode } from '../../scripts/crm/tiktok-short-code-pure';
import { CARD, CARD_V3, SAFE, cardLines, cardLinesV3, cardTint, cardStale, cardTintV3, cardV3On, formatRwfShort, glassGraph, inkContrast, quantile } from '../../scripts/crm/tiktok-v2-pure';
import { loadFont, textShape } from '../../scripts/crm/tiktok-v3-text';
import { join } from 'node:path';

const row = (over: Partial<PostRow> = {}): PostRow =>
  ({
    id: 6972,
    code: null,
    source: 'TIKTOK',
    priceMonth: 300_000,
    bedrooms: 2,
    bathrooms: 1,
    propertyType: 'Villa',
    photoUrls: [],
    area: 'KIMIHURURA',
    district: 'Gasabo',
    hostSourceId: 'tiktok:somebroker',
    postedAt: null,
    lostAt: null,
    ...over,
  }) as PostRow;

describe('formatRwfShort', () => {
  it.each([
    [300_000, '300K'],
    [85_000, '85K'],
    [1_250_000, '1.25M'],
    [1_000_000, '1M'],
    [1_500_000, '1.5M'],
    [85_500, '85.5K'],
    [999_999, '1M'],
    [950, '950'],
    [0, '0'],
    [Number.NaN, '0'],
  ])('%d → %s', (n, s) => expect(formatRwfShort(n)).toBe(s));
});

describe('cardLinesV3 — the listing page title block, nothing invented', () => {
  it('title, facts and rent from the listing', () => {
    const l = cardLinesV3(row({ kitchen: true, bathrooms: 1 }), '+250 780 984 777');
    expect(l.title).toBe('2-bedroom villa in Kimihurura');
    expect(l.details).toBe('2 bedrooms · 1 kitchen · 1 bathroom');
    expect(l.price).toBe('300K / mo');
    expect(l.contact).toBe('Chat only · wa.me/250780984777');
    expect(l.code).toBe('K6972');
  });
  it('a kitchen only when the listing has the Kitchen amenity; a bathroom only when it has a count', () => {
    expect(cardLinesV3(row({ bathrooms: 2 }), '').details).toBe('2 bedrooms · 2 bathrooms');
    expect(cardLinesV3(row({ kitchen: false, bathrooms: null, bedrooms: 1 }), '').details).toBe('1 bedroom');
    expect(cardLinesV3(row({ bathrooms: 1.5 }), '').details).toBe('2 bedrooms · 1.5 bathrooms');
    expect(cardLinesV3(row({ bedrooms: null, bathrooms: null }), '').details).toBe('');
  });
  it('a room or a studio is not "2-bedroom"; a home with no beds is just its kind', () => {
    expect(cardLinesV3(row({ propertyType: 'Rooms', bedrooms: 1 }), '').title).toBe('Room in Kimihurura');
    expect(cardLinesV3(row({ propertyType: 'Tinyhouse', bedrooms: 1 }), '').title).toBe('Studio in Kimihurura');
    expect(cardLinesV3(row({ propertyType: 'Apartment', bedrooms: null }), '').title).toBe('Apartment in Kimihurura');
    expect(cardLinesV3(row({ area: null, district: null }), '').title).toBe('2-bedroom villa in Kigali');
  });
  it('carries the short code when one is given, and no contact when there is no number', () => {
    const l = cardLinesV3(row(), '', 'No. 72');
    expect(l.code).toBe('No. 72');
    expect(l.contact).toBeNull();
  });
});

describe('CARD_V3 geometry', () => {
  it('is below TikTok’s top bar, full width with an equal margin each side, and inside the frame', () => {
    expect(CARD_V3.y).toBe(150);
    expect(CARD_V3.y).toBeGreaterThan(SAFE.top);
    expect(CARD_V3.x).toBe(48);
    expect(1080 - (CARD_V3.x + CARD_V3.w)).toBe(CARD_V3.x);
    expect(CARD_V3.w).toBe(984);
    expect(CARD_V3.y + CARD_V3.h).toBeLessThan(900);
  });
});

describe('cardTintV3 — the white veil keeps the dark ink readable', () => {
  it('lifts the darkest footage to 4.5:1 against the ink, whatever is behind', () => {
    for (const p10 of [0, 0.005, 0.02, 0.1, 0.2, 0.3]) {
      const a = cardTintV3(p10, 0.1);
      expect(inkContrast(a, p10), `p10 ${p10} tint ${a}`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('is more opaque over bright footage, never under 0.42 nor over 0.90', () => {
    expect(cardTintV3(0.3, 0.95)).toBeGreaterThan(cardTintV3(0.3, 0.1));
    expect(cardTintV3(0.3, 0.95)).toBeLessThanOrEqual(0.9);
    expect(cardTintV3(1, 1)).toBeLessThanOrEqual(0.9);
    expect(cardTintV3(0.95, 0)).toBeGreaterThanOrEqual(0.42);
  });
  it('quantile reads an ascending list', () => {
    expect(quantile([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1], 0.1)).toBe(0.2);
    expect(quantile([], 0.5)).toBe(0.5);
  });
});

describe('glassGraph — v3 lands from above, v2 is byte-for-byte what it was', () => {
  const inputs = { shadow: 1, dx: 2, dy: 3, mask: 4, face: 5, shadowPad: 60 };
  it('v2 (no card argument, no tuning) is unchanged', () => {
    const g = glassGraph(inputs);
    expect(g).toContain('eq=saturation=1.35:brightness=0.02');
    expect(g).toContain("overlay=x=56:y='1166+24*max(0\\,1-(t-0.6)/0.4)'");
    expect(g).toContain("overlay=x=-4:y='1106+24*max(0\\,1-(t-0.6)/0.4)'");
    expect(g).toContain('crop=916:306:32:1142');
  });
  it('v3 starts above its place and moves down to y=150', () => {
    const g = glassGraph({ ...inputs, shadowPad: 90, sat: 1.25, bright: 0.04 }, CARD_V3);
    expect(g).toContain("overlay=x=48:y='150-24*max(0\\,1-(t-0.6)/0.4)'");
    expect(g).toContain('eq=saturation=1.25:brightness=0.04');
    expect(g).toContain('crop=1032:316:24:126');
    expect(g).not.toContain('+-');
  });
});

describe('flags are off unless set, and read each time', () => {
  it('TIKTOK_CARD', () => {
    expect(cardV3On({})).toBe(false);
    expect(cardV3On({ TIKTOK_CARD: 'v2' })).toBe(false);
    expect(cardV3On({ TIKTOK_CARD: 'v3' })).toBe(true);
  });
  it('TIKTOK_TAGS_V3', () => {
    expect(tagsV3On({})).toBe(false);
    expect(tagsV3On({ TIKTOK_TAGS_V3: '1' })).toBe(true);
  });
  it('with no flag the v2 card lines (plus the company line) and caption are what they were', () => {
    expect(cardLines(row(), '+250 780 984 777')).toEqual({ price: 'RWF 300,000 / month', home: '2-bedroom villa · Kimihurura', contact: 'Chat only · wa.me/250780984777 · send', code: 'K6972', company: 'Mkan is a product of Databayt Ltd · TIN 157332933' });
    expect(captionV2(row(), '+250 780 984 777', { tags: false })).toBe(
      ['2-bedroom villa, KIMIHURURA, RWF 300,000 a month', 'WhatsApp chat only (no calls): wa.me/250780984777?text=send%20K6972%20s%3Atiktok', 'Video: @somebroker', '#kigali #houseforrent'].join('\n'),
    );
    expect(captionV2(row(), '+250 780 984 777')).toBe(captionV2(row(), '+250 780 984 777', { tags: false }));
  });
});

describe('captionV2 follow ask — lever 4', () => {
  it('is off unless TIKTOK_FOLLOW_ASK=1', () => {
    expect(followAskOn({})).toBe(false);
    expect(followAskOn({ TIKTOK_FOLLOW_ASK: '1' })).toBe(true);
  });
  it('adds one line under the WhatsApp line, which stays second, and is read back from the live caption', () => {
    const c = captionV2(row(), '+250 780 984 777', { short: 72, tags: false, follow: true });
    expect(c.split('\n')[1]).toBe('WhatsApp chat only (no calls): wa.me/250780984777?text=send%2072%20s%3Atiktok');
    expect(c.split('\n')[2]).toBe(FOLLOW_ASK_V2);
    expect(captionMarks(c)).toEqual({ askFollow: true, waLine: 2 });
    // TikTok returns the description on one line: the code still reads.
    expect(refInText(captionV2(row(), '+250 780 984 777', { follow: true }).replace(/\n/g, ' '))).toBe('K6972');
    expect(captionMarks(captionV2(row(), '+250 780 984 777', { follow: false })).askFollow).toBe(false);
  });
});

describe('tagsV3 — lever 13', () => {
  it('house: the fixed set + the area, #houseforrent once, at most 6', () => {
    expect(tagsV3(row())).toEqual(['#houseforrent', '#kigali', '#kimihurura', '#inzuikodeshwa', '#rwanda']);
  });
  it('apartment and room lead with their own tag, then #houseforrent', () => {
    expect(tagsV3(row({ propertyType: 'Apartment' }))).toEqual(['#apartmentforrent', '#houseforrent', '#kigali', '#kimihurura', '#inzuikodeshwa', '#rwanda']);
    expect(tagsV3(row({ propertyType: 'Rooms' }))[0]).toBe('#roomforrent');
    expect(tagsV3(row({ propertyType: 'Tinyhouse' }))[0]).toBe('#roomforrent');
  });
  it('dedupes an area of Kigali, strips a messy one, and drops an empty one', () => {
    expect(tagsV3(row({ area: 'Kigali' }))).toEqual(['#houseforrent', '#kigali', '#inzuikodeshwa', '#rwanda']);
    expect(tagsV3(row({ area: 'Nyamirambo / Cyivugiza' }))).toContain('#nyamiramboCyivugiza'.toLowerCase());
    expect(tagsV3(row({ area: null, district: null }))).toEqual(['#houseforrent', '#kigali', '#inzuikodeshwa', '#rwanda']);
    expect(tagsV3(row({ propertyType: 'Apartment' })).length).toBeLessThanOrEqual(6);
  });
  it('the caption carries them only when asked', () => {
    expect(captionV2(row(), '+250 780 984 777', { tags: true }).split('\n').pop()).toBe('#houseforrent #kigali #kimihurura #inzuikodeshwa #rwanda');
  });
});

describe('lever 14 in the caption and its readers', () => {
  it('a short code replaces the K code in the caption line only', () => {
    const c = captionV2(row(), '+250 780 984 777', { short: 72, tags: false });
    expect(c).toContain('wa.me/250780984777?text=send%2072%20s%3Atiktok');
    expect(c).not.toContain('K6972');
  });
  it('refInText still reads K codes, and reads "send 72" through the pool', () => {
    expect(refInText(captionV2(row(), '+250 780 984 777', { tags: false }))).toBe('K6972');
    const pool = reserveCode({}, { listingId: 6972, ref: 'K6972' }, Date.parse('2026-12-01T08:00:00Z')).pool;
    const cap = captionV2(row(), '+250 780 984 777', { short: 10, tags: false });
    expect(refInText(cap)).toBeNull(); // no pool: a bare number is not a ref
    expect(refInText(cap, { pool, at: Date.parse('2026-12-01T12:00:00Z') })).toBe('K6972');
    expect(refInText(cap, { pool, at: Date.parse('2026-11-01T12:00:00Z') })).toBeNull(); // a post from before the reservation
    expect(refInText('WhatsApp chat only: wa.me/250780984777 and send No. 10', { pool, at: Date.parse('2026-12-01T12:00:00Z') })).toBe('K6972');
  });
});

describe('outlined text — the fonts are really used', () => {
  const FONTS = join(__dirname, '..', '..', 'scripts', 'crm', 'assets', 'fonts');
  const bric = loadFont(join(FONTS, 'BricolageGrotesque-SemiBold.ttf'));
  const med = loadFont(join(FONTS, 'Figtree-Medium.ttf'));
  const semi = loadFont(join(FONTS, 'Figtree-SemiBold.ttf'));
  const w = (f: typeof med, s: string) => textShape(f, s, { size: 40, fill: '#000' }).w;
  it('the three faces measure differently (a system fallback would give one width)', () => {
    const t = '2-bedroom house in Kimihurura';
    expect(new Set([w(bric, t), w(med, t), w(semi, t)]).size).toBe(3);
  });
  it('draws outlines for letters, digits and the middle dot, and shrinks to fit', () => {
    for (const ch of ['A', 'k', '3', '·', 'é']) expect(semi.glyph(ch).d.length, ch).toBeGreaterThan(20);
    expect(semi.cap).toBeGreaterThan(500);
    const full = textShape(bric, 'A very long place name in Kigali that cannot fit', { size: 54, fill: '#000' });
    const fit = textShape(bric, 'A very long place name in Kigali that cannot fit', { size: 54, fill: '#000', maxW: 500 });
    expect(fit.w).toBeLessThanOrEqual(500);
    expect(fit.size).toBeLessThan(full.size);
  });
  it('a missing font is an error, never a silent swap', () => {
    expect(() => loadFont(join(FONTS, 'Nope.ttf'))).toThrow(/card font missing/);
  });
});

describe('CARD (v2) is untouched', () => {
  it('keeps its rectangle', () => {
    expect(CARD).toMatchObject({ x: 56, y: 1166, w: 868, h: 258, r: 48 });
    expect(cardTint(0.5)).toBeGreaterThan(0.22);
  });
});

describe('cardStale', () => {
  it('flags a render made under the other card', () => {
    expect(cardStale({ card: { tint: 0.5 } as { format?: string } }, { TIKTOK_CARD: 'v3' })).toBe(true);
    expect(cardStale({ card: { format: 'v3' } }, {})).toBe(true);
  });
  it('passes a render made under the card in force, or one with no card', () => {
    expect(cardStale({ card: { format: 'v3' } }, { TIKTOK_CARD: 'v3' })).toBe(false);
    expect(cardStale({ card: {} }, {})).toBe(false);
    expect(cardStale({ card: null }, { TIKTOK_CARD: 'v3' })).toBe(false);
    expect(cardStale({}, { TIKTOK_CARD: 'v3' })).toBe(false);
  });
});

describe('the chat link replaces the bare number (issue #129)', () => {
  it('no caption or card text carries the number a viewer could dial', () => {
    for (const t of [captionV2(row(), '+250 780 984 777'), captionV2(row(), '+250 780 984 777', { short: 72 }), cardLines(row(), '+250 780 984 777').contact, cardLinesV3(row(), '+250 780 984 777').contact ?? '']) {
      expect(t).not.toMatch(/780[ -]984[ -]777/);
      expect(t).toContain('wa.me/250780984777');
    }
  });
  it('the link carries the source marker the chat reads', () => {
    expect(captionV2(row(), '+250 780 984 777')).toContain('s%3Atiktok');
  });
});
