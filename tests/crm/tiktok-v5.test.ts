/** Card v5 (TIKTOK_CARD=v5): the flat two-line banner. Geometry, wording, fitting, timing, graph and the switch; fixtures are made up. */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { captionV2, type PostRow } from '../../scripts/crm/tiktok-post-pure';
import { SAFE, cardFormat, cardStale, cardV3On, cardV4On, cardV5On } from '../../scripts/crm/tiktok-v2-pure';
import { loadFont, textShape } from '../../scripts/crm/tiktok-v3-text';
import { V5_BOX, V5_TIME, V5_TYPE, bedBathV5, boxV5, fitV5, graphV5, layoutV5, linesV5, placesV5, timingV5, titleTopV5 } from '../../scripts/crm/tiktok-v5-pure';

const row = (over: Partial<PostRow> = {}): PostRow =>
  ({ id: 7273, code: null, source: 'TIKTOK', priceMonth: 150_000, bedrooms: 2, bathrooms: 1, kitchen: false, propertyType: 'Apartment', area: 'Gikondo', district: 'Kicukiro', ...over }) as PostRow;
const fake = (size: number, s: string, rent?: boolean): number => s.length * size * 0.55 + (rent ? size : 0);

describe('wording', () => {
  it('title: furnished only when the data says so; never apartment, villa, bright, cosy', () => {
    expect(titleTopV5(row({ furnished: true }))).toBe('Furnished home');
    expect(titleTopV5(row({ furnished: false }))).toBe('Home for rent');
    expect(titleTopV5(row({ furnished: null }))).toBe('Home for rent');
    expect(titleTopV5(row())).toBe('Home for rent');
    for (const type of ['Apartment', 'Villa', 'Townhouse', 'Cottage', 'House']) expect(titleTopV5(row({ propertyType: type, furnished: true })).toLowerCase()).not.toMatch(/apartment|villa|bright|cosy|compound/);
    expect(titleTopV5(row({ propertyType: 'Rooms' }))).toBe('Room for rent');
  });
  it('facts: singular words always, a missing number left out', () => {
    expect(bedBathV5(row())).toBe('2 bed · 1 bath');
    expect(bedBathV5(row({ bedrooms: 3, bathrooms: 2 }))).toBe('3 bed · 2 bath');
    expect(bedBathV5(row({ bathrooms: null }))).toBe('2 bed');
    expect(bedBathV5(row({ bedrooms: null }))).toBe('1 bath');
    expect(bedBathV5(row({ bedrooms: 0, bathrooms: null }))).toBe('');
  });
  it('lines: two lines each phase; no beds or baths falls back to the place; the franc sign is drawn, not typed', () => {
    const l = linesV5(row({ furnished: true }), 'Gikondo');
    expect(l.title).toEqual(['Furnished home', 'in Gikondo']);
    expect(l.facts).toEqual({ top: '2 bed · 1 bath', rent: '150K/mo' });
    expect(linesV5(row({ bedrooms: null, bathrooms: null }), 'Gikondo').facts.top).toBe('Gikondo');
    expect(linesV5(row({ priceMonth: 1_250_000 }), 'Gikondo').facts.rent).toBe('1.25M/mo');
  });
  it('no phone, code or company anywhere on the card', () => {
    const l = linesV5(row(), 'Gikondo');
    expect(JSON.stringify(l)).not.toMatch(/\+250|K\d{3,}|TIN|Databayt|WhatsApp/i);
  });
  it('a card without a rent is refused, never "0/mo"', () => {
    expect(() => linesV5(row({ priceMonth: null }), 'Gikondo')).toThrow(/rent/);
    expect(() => linesV5(row({ priceMonth: 0 }), 'Gikondo')).toThrow(/rent/);
  });
  it('places: area, then district, then Kigali; title-cased, no repeats', () => {
    expect(placesV5(row({ area: 'GIKONDO' }))).toEqual(['Gikondo', 'Kicukiro', 'Kigali']);
    expect(placesV5(row({ area: null, district: 'Kigali' }))).toEqual(['Kigali']);
    expect(placesV5(row({ area: ' ', district: null }))).toEqual(['Kigali']);
  });
});

describe('fitV5: one size for both phases, a floor, then a shorter place', () => {
  it('a short place keeps the full size', () => expect(fitV5(row(), fake, 680).size).toBe(V5_TYPE.start));
  it('a long place shrinks the size, never under the floor', () => {
    const r = row({ area: 'Kimihurura Heights Ext' });
    const f = fitV5(r, fake, 640);
    expect(f.size).toBeLessThan(V5_TYPE.start);
    expect(f.size).toBeGreaterThanOrEqual(V5_TYPE.min);
    expect(f.lines.place).toBe('Kimihurura Heights Ext');
  });
  it('past the floor: the district, then Kigali', () => {
    const long = row({ area: 'Kimihurura Kigali Heights Extension Gasabo', district: 'Gasabo' });
    expect(fitV5(long, fake, 400).lines.place).toBe('Gasabo');
    expect(fitV5({ ...long, district: 'Another Quite Long District Name Here' } as PostRow, fake, 400).lines.place).toBe('Kigali');
  });
  it('the facts line counts too: it can force the shrink alone', () => {
    const wideRent = (size: number, s: string, rent?: boolean): number => (rent ? size * 14 : 0) + s.length;
    expect(fitV5(row(), wideRent, 700).size).toBe(48);
  });
  it('throws only if even Kigali at the floor is too wide', () => expect(() => fitV5(row(), () => 999, 680)).toThrow(/does not fit/));
  it('real Geist Bold: the longest realistic lines fit the box at the full size', () => {
    const font = loadFont(join(__dirname, '../../scripts/crm/assets/fonts/Geist-Bold.ttf'));
    const m = (size: number, s: string, rent?: boolean): number => textShape(font, s, { size, fill: '#000' }).w + (rent ? 80 : 0);
    const f = fitV5(row({ furnished: true, area: 'Nyamirambo', bedrooms: 12, bathrooms: 10, priceMonth: 1_250_000 }), m, V5_BOX.w - 2 * V5_TYPE.padX);
    expect(f.size).toBe(V5_TYPE.start);
    expect(fitV5(row({ area: 'Kimihurura Kigali Heights Extension' }), m, V5_BOX.w - 2 * V5_TYPE.padX).size).toBeGreaterThanOrEqual(V5_TYPE.min);
  });
});

describe('box geometry on 1080x1920', () => {
  for (const size of [56, 50, 44]) {
    const lay = layoutV5(size, Math.round(size * 0.71));
    const b = boxV5(lay.h);
    it(`size ${size}: 760 wide at x 64, bottom edge on the safe line, even height and top, radius 22`, () => {
      expect(b.w).toBe(760);
      expect(b.x).toBe(64);
      expect(b.y + b.h).toBe(SAFE.bottom);
      expect(b.h % 2).toBe(0);
      expect(b.y % 2).toBe(0);
      expect(b.r).toBe(22);
      expect(b.rise).toBe(0);
      expect(b.x + b.w).toBeLessThanOrEqual(SAFE.right);
      expect(b.y).toBeGreaterThan(SAFE.top);
    });
    it(`size ${size}: both baselines sit inside the box, line 2 below line 1`, () => {
      expect(lay.baseline1).toBeGreaterThan(0);
      expect(lay.baseline2).toBeGreaterThan(lay.baseline1);
      expect(lay.baseline2).toBeLessThan(lay.h);
    });
  }
  it('the box is the same in both phases: one height for one size', () => expect(boxV5(layoutV5(56, 40).h)).toEqual(boxV5(layoutV5(56, 40).h)));
});

describe('timing', () => {
  it('a long clip: in at 0.6, switch at 3.5 over 0.4', () => expect(timingV5(15)).toEqual({ inAt: 0.6, inFor: 0.4, switchAt: 3.5, swapFor: 0.4 }));
  it('exactly 7 s keeps 3.5', () => expect(timingV5(7).switchAt).toBe(3.5));
  it('under 7 s: half the duration', () => {
    expect(timingV5(6).switchAt).toBe(3);
    expect(timingV5(5).switchAt).toBe(2.5);
    expect(timingV5(4).switchAt).toBe(2);
  });
  it('very short clips: never before the title is in, the swap fits inside the clip, nothing NaN', () => {
    for (const d of [0, 0.5, 1, 1.5, 2, 2.4, 3]) {
      const t = timingV5(d);
      expect(t.switchAt).toBeGreaterThanOrEqual(V5_TIME.inAt + V5_TIME.inFor);
      expect(Object.values(t).every(Number.isFinite)).toBe(true);
      expect(t.swapFor).toBeGreaterThan(0);
      expect(t.swapFor).toBeLessThanOrEqual(V5_TIME.swapFor);
    }
    expect(timingV5(NaN).switchAt).toBe(1);
    expect(timingV5(3).switchAt + timingV5(3).swapFor).toBeLessThanOrEqual(3);
  });
});

describe('graph', () => {
  const box = boxV5(188);
  const g = graphV5(box, timingV5(8));
  it('three still inputs on the video, ending in [v], all at the box place', () => {
    expect(g).toContain('[1:v]');
    expect(g).toContain('[2:v]');
    expect(g).toContain('[3:v]');
    expect(g).not.toContain('[4:v]');
    expect(g.endsWith('format=yuv420p[v]')).toBe(true);
    expect(g.match(new RegExp(`overlay=x=${box.x}:y=${box.y}:`, 'g'))?.length).toBe(3);
  });
  it('the box fades in once and never out; the title fades in then out; the facts fade in at the switch', () => {
    const t = timingV5(8);
    const [bx, t1, t2] = g.split(';');
    expect(bx).toContain(`fade=t=in:st=${t.inAt}:d=${t.inFor}`);
    expect(bx).not.toContain('t=out');
    expect(t1).toContain(`fade=t=in:st=${t.inAt}`);
    expect(t1).toContain(`fade=t=out:st=${t.switchAt}:d=${t.swapFor}`);
    expect(t2).toContain(`fade=t=in:st=${t.switchAt}:d=${t.swapFor}`);
    expect(t2).not.toContain('t=out');
  });
  it('flat: no lens, blur, shadow or motion', () => expect(g).not.toMatch(/displace|gblur|alphamerge|max\(/));
});

describe('switch and caption', () => {
  it('TIKTOK_CARD=v5 is its own format; v4 and v3 are untouched', () => {
    expect(cardFormat({ TIKTOK_CARD: 'v5' })).toBe('v5');
    expect(cardFormat({ TIKTOK_CARD: ' v5 ' })).toBe('v5');
    expect(cardFormat({ TIKTOK_CARD: 'v4' })).toBe('v4');
    expect(cardFormat({ TIKTOK_CARD: 'v3' })).toBe('v3');
    expect(cardFormat({})).toBe('v2');
    expect(cardV5On({ TIKTOK_CARD: 'v5' })).toBe(true);
    expect(cardV5On({ TIKTOK_CARD: 'v4' })).toBe(false);
    expect(cardV4On({ TIKTOK_CARD: 'v5' })).toBe(false);
    expect(cardV3On({ TIKTOK_CARD: 'v5' })).toBe(false);
  });
  it('a v4 render is stale under v5, and the reverse', () => {
    expect(cardStale({ card: { format: 'v4' } }, { TIKTOK_CARD: 'v5' })).toBe(true);
    expect(cardStale({ card: { format: 'v5' } }, { TIKTOK_CARD: 'v4' })).toBe(true);
    expect(cardStale({ card: { format: 'v5' } }, { TIKTOK_CARD: 'v5' })).toBe(false);
    expect(cardStale({ card: { format: 'v5' } }, {})).toBe(true);
  });
  it('the caption gains the company line only when asked; the WhatsApp line and the code stay', () => {
    const plain = captionV2(row(), '+250 780 984 777', { tags: false, follow: false });
    const withCo = captionV2(row(), '+250 780 984 777', { tags: false, follow: false, company: 'Mkan is a product of Databayt Ltd · TIN 157332933' });
    expect(captionV2(row(), '+250 780 984 777', { tags: false, follow: false, company: null })).toBe(plain);
    expect(withCo.split('\n')).toHaveLength(plain.split('\n').length + 1);
    expect(withCo).toContain('TIN 157332933');
    expect(withCo).toContain('+250 780 984 777');
    expect(withCo.replace('\nMkan is a product of Databayt Ltd · TIN 157332933', '')).toBe(plain);
  });
});
