/** Card v6's still (TIKTOK_CARD=v6): one transparent PNG, the flat light box with its two lines. Geist Bold as outlines (tiktok-v3-text.ts). */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

import type { PostRow } from './tiktok-post-pure';
import { FONTS } from './tiktok-v2-card';
import { BRAND, type CardGeom } from './tiktok-v2-pure';
import { loadFont, textShape } from './tiktok-v3-text';
import { V6_BOX, V6_FILL, V6_TYPE, type LinesV6, boxV6, fitV6, layoutV6 } from './tiktok-v6-pure';

export interface CardStillV6 {
  card: string;
  geom: CardGeom;
  lines: LinesV6;
  sizes: { title: number; facts: number };
}

export async function cardStillV6(dir: string, r: PostRow, split = false): Promise<CardStillV6> {
  const font = loadFont(join(FONTS, 'Geist-Bold.ttf'));
  const text = (s: string, size: number) => textShape(font, s, { size, fill: BRAND.ink });
  const cap = (size: number): number => Math.round((font.cap / font.upem) * size);
  const fit = fitV6(r, (size, s) => text(s, size).w, V6_BOX.right - V6_BOX.x - 2 * V6_TYPE.padX, split);
  const lay = layoutV6(cap(fit.title), cap(fit.facts), fit.lines.title.length);
  const geom = boxV6(fit.w, lay.h);
  const titles = fit.lines.title.map((t) => text(t, fit.title));
  const facts = text(fit.lines.facts, fit.facts);
  const card = join(dir, 'card-v6.png');
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${geom.w}" height="${geom.h}"><rect width="${geom.w}" height="${geom.h}" rx="${geom.r}" fill="#ffffff" fill-opacity="${V6_FILL}"/></svg>`))
    .composite([
      ...(await Promise.all(titles.map(async (t, i) => ({ input: await sharp(Buffer.from(t.svg)).png().toBuffer(), left: V6_TYPE.padX, top: lay.title[i]! - t.baseline })))),
      { input: await sharp(Buffer.from(facts.svg)).png().toBuffer(), left: V6_TYPE.padX, top: lay.facts - facts.baseline },
    ])
    .png()
    .toFile(card);
  const sizes = { title: fit.title, facts: fit.facts };
  writeFileSync(join(dir, 'card.json'), JSON.stringify({ format: 'v6', lines: fit.lines, geom, sizes }, null, 2));
  return { card, geom, lines: fit.lines, sizes };
}
