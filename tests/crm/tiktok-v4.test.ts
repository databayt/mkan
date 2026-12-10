/** Card v4 (TIKTOK_CARD=v4): the news-caption look. Geometry, bracket, wrapping and wording; fixtures are made up. */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import type { PostRow } from '../../scripts/crm/tiktok-post-pure';
import { FRAME, SAFE, cardFormat, cardStale, cardV3On, glassGraph } from '../../scripts/crm/tiktok-v2-pure';
import { V4_BOX, V4_BRACKET, V4_SIZES, boxV4, bracketV4, cardLinesV4, fitTitle, graphV4, layoutV4, localPhone, wrapTitle } from '../../scripts/crm/tiktok-v4-pure';
import { loadFont, textShape } from '../../scripts/crm/tiktok-v3-text';

const row = (over: Partial<PostRow> = {}): PostRow =>
  ({ id: 7273, code: null, source: 'TIKTOK', priceMonth: 1_327_500, bedrooms: 3, bathrooms: 3, kitchen: false, propertyType: 'Apartment', area: 'Rebero', district: null, ...over }) as PostRow;
const fakeWidth = (size: number) => (s: string): number => s.length * size * 0.55;

describe('cardLinesV4', () => {
  it('headline, rent, and one small line that keeps the code', () => {
    const l = cardLinesV4(row(), '+250 780 984 777', 'No. 44');
    expect(l.title).toBe('3-bedroom apartment, Rebero');
    expect(l.price).toBe('RF 1.33M / month');
    expect(l.sub).toBe('WhatsApp chat only · 0780 984 777 · No. 44');
  });
  it('no number: still says chat and keeps the code', () => {
    expect(cardLinesV4(row(), '', 'No. 44').sub).toBe('Chat only · No. 44');
  });
  it('rooms and studios read as a kind, not a bedroom count', () => {
    expect(cardLinesV4(row({ propertyType: 'Rooms', bedrooms: 1, area: 'Remera' }), '').title).toBe('Room, Remera');
  });
  it('local phone format', () => {
    expect(localPhone('+250 780 984 777')).toBe('0780 984 777');
    expect(localPhone('0780984777')).not.toBe('');
  });
});

describe('wrapTitle / fitTitle', () => {
  it('one line when it fits, else the most even two-line split', () => {
    expect(wrapTitle('Room, Remera', 700, fakeWidth(68))).toEqual(['Room, Remera']);
    expect(wrapTitle('3-bedroom apartment, Rebero', 700, fakeWidth(68))).toEqual(['3-bedroom', 'apartment, Rebero']);
  });
  it('never more than two lines: a title that needs three shrinks first', () => {
    const t = '4-bedroom apartment, Kimihurura Extension';
    expect(wrapTitle(t, 600, fakeWidth(68))).toBeNull();
    const f = fitTitle(t, 600, fakeWidth);
    expect(f.lines.length).toBeLessThanOrEqual(2);
    expect(f.size).toBeLessThan(V4_SIZES.title);
    expect(Math.max(...f.lines.map(fakeWidth(f.size)))).toBeLessThanOrEqual(600);
  });
  it('a title that fits keeps the full size', () => expect(fitTitle('Room, Remera', 700, fakeWidth).size).toBe(V4_SIZES.title));
  it('real Geist Bold: the sample headline takes two lines inside the box at full size', () => {
    const font = loadFont(join(__dirname, '../../scripts/crm/assets/fonts/Geist-Bold.ttf'));
    const f = fitTitle('3-bedroom apartment, Rebero', V4_BOX.w - 80, (size) => (s) => textShape(font, s, { size, fill: '#fff' }).w);
    expect(f.size).toBe(V4_SIZES.title);
    expect(f.lines.length).toBe(2);
  });
});

describe('box geometry on 1080x1920', () => {
  for (const lines of [1, 2]) {
    const lay = layoutV4({ titleLines: lines, titleSize: 68, priceSize: 64, subSize: 40, cap: 0.71 });
    const b = boxV4(lay.h);
    it(`${lines}-line title: inside the TikTok safe area, centred low`, () => {
      expect(b.x).toBeGreaterThanOrEqual(SAFE.left + V4_BRACKET.gap + V4_BRACKET.t);
      expect(b.x + b.w).toBeLessThanOrEqual(SAFE.right);
      expect(b.y).toBeGreaterThan(SAFE.top);
      expect(b.y + b.h).toBeLessThanOrEqual(SAFE.bottom);
      const c = (b.y + b.h / 2) / FRAME.h;
      expect(c).toBeGreaterThanOrEqual(0.62);
      expect(c).toBeLessThanOrEqual(0.66);
      expect(b.r).toBe(22);
    });
    it(`${lines}-line title: the last baseline sits inside the box`, () => expect(lay.subBaseline).toBeLessThan(lay.h));
  }
  it('a tall box is pushed up, never into the caption area', () => {
    const b = boxV4(700);
    expect(b.y + b.h).toBeLessThanOrEqual(SAFE.bottom);
  });
});

describe('bracket', () => {
  const box = boxV4(320);
  const b = bracketV4(box);
  it('hugs the top-left outside corner, 6 px off the box', () => {
    expect(b.x + b.t + V4_BRACKET.gap).toBe(box.x);
    expect(b.y + b.t + V4_BRACKET.gap).toBe(box.y);
    expect(b.size).toBe(44);
    expect(b.t).toBe(11);
  });
  it('stays on the frame', () => {
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.y).toBeGreaterThanOrEqual(SAFE.top);
  });
});

describe('graph and switch', () => {
  it('graphV4 is glassGraph plus a faded, rising bracket input, ending in [v]', () => {
    const box = boxV4(320);
    const g = graphV4(60, box);
    expect(g).toContain('[6:v]');
    expect(g.endsWith('[v]')).toBe(true);
    expect(g.startsWith(glassGraph({ shadow: 1, dx: 2, dy: 3, mask: 4, face: 5, shadowPad: 60, sat: 1.25, bright: 0.04 }, box).slice(0, 40))).toBe(true);
    expect(g).toContain(`fade=t=in:st=${box.inAt}:d=${box.inFor}`);
  });
  it('TIKTOK_CARD', () => {
    expect(cardFormat({})).toBe('v2');
    expect(cardFormat({ TIKTOK_CARD: 'v3' })).toBe('v3');
    expect(cardFormat({ TIKTOK_CARD: 'v4' })).toBe('v4');
    expect(cardV3On({ TIKTOK_CARD: 'v4' })).toBe(false);
  });
  it('a render under another card is stale', () => {
    expect(cardStale({ card: { format: 'v3' } }, { TIKTOK_CARD: 'v4' })).toBe(true);
    expect(cardStale({ card: { format: 'v4' } }, { TIKTOK_CARD: 'v4' })).toBe(false);
    expect(cardStale({ card: { format: 'v4' } }, { TIKTOK_CARD: 'v3' })).toBe(true);
    expect(cardStale({ card: {} }, {})).toBe(false);
  });

  it('boxV4 keeps the box height and top even, so the 4:2:0 crop matches the maps', () => {
    for (const h of [248, 249, 251, 322, 223]) {
      const b = boxV4(h);
      expect(b.h % 2).toBe(0);
      expect(b.y % 2).toBe(0);
      expect(b.h - h).toBeLessThanOrEqual(1);
    }
  });
});
