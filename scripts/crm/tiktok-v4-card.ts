/**
 * Card v4's stills (TIKTOK_CARD=v4): the reference banner's place in Liquid Glass, made with sharp; tiktok-v2-pure.ts
 * glassGraph lays the box on the video exactly as it does v3's, and tiktok-v4-pure.ts withBracket adds the corner bracket
 * outside it. The glass is v3's (tiktok-v3-card.ts): a frosted white veil as opaque as the picture under it needs, a sheen
 * from the top, a bright rim, refraction at the edge and a soft wide shadow; the ink is BRAND.ink. Text is Geist Bold as
 * outlines (tiktok-v3-text.ts: sharp ignores fontfile). Geist is SIL OFL 1.1 (scripts/crm/assets/fonts).
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp, { type OverlayOptions } from 'sharp';

import { FONTS, type CardStills } from './tiktok-v2-card';
import { BRAND, type CardGeom, displacementMaps } from './tiktok-v2-pure';
import { V4_BOX, V4_BRACKET, V4_PAD, V4_TINT_DEFAULT, V4_SIZES, type CardLinesV4, boxV4, bracketV4, fitTitle, layoutV4 } from './tiktok-v4-pure';
import { loadFont, textShape } from './tiktok-v3-text';

const BOLD = join(FONTS, 'Geist-Bold.ttf');
const WHITE = '#ffffff';
const INK = BRAND.ink;

export interface CardStillsV4 extends CardStills {
  bracket: string;
  geom: CardGeom;
  sizes: { title: number; price: number; sub: number };
  titleLines: string[];
  /** The white veil's opacity used. */
  tint: number;
}

/**
 * Writes card v4's stills into `dir` for these lines; returns their paths and the box's place on the frame. `tint` is the
 * white veil's opacity, or a function that measures the picture under the box (its place is known only once the text is
 * laid out) and returns it, as the reel render does with cardTintV3.
 */
export async function cardStillsV4(dir: string, lines: CardLinesV4, tint: number | ((box: CardGeom) => Promise<number>) = V4_TINT_DEFAULT): Promise<CardStillsV4> {
  const font = loadFont(BOLD);
  const maxW = V4_BOX.w - 2 * V4_PAD.x;
  const widthAt = (size: number) => (s: string): number => textShape(font, s, { size, fill: INK }).w;

  const fit = fitTitle(lines.title, maxW, widthAt);
  const titles = fit.lines.map((t) => textShape(font, t, { size: fit.size, fill: INK, maxW }));
  const price = textShape(font, lines.price, { size: Math.min(V4_SIZES.price, fit.size), fill: INK, maxW });
  const sub = textShape(font, lines.sub, { size: V4_SIZES.sub, fill: INK, alpha: 0.74, maxW });
  if (titles.some((t) => t.w > maxW) || sub.size < V4_SIZES.subMin) throw new Error(`card v4: "${lines.title}" / "${lines.sub}" do not fit the box`);

  const company = lines.company ? textShape(font, lines.company, { size: V4_SIZES.company, fill: INK, alpha: 0.6, maxW }) : null;
  const lay = layoutV4({ titleLines: titles.length, titleSize: fit.size, priceSize: price.size, subSize: sub.size, cap: font.cap / font.upem });
  // The trust line, small and faint, one sub-line's gap under the sub line; the box grows by what it takes.
  const companyBaseline = company ? lay.subBaseline + Math.round(V4_SIZES.sub * 0.22) + 18 + Math.round(company.cap) : 0;
  const geom = boxV4(company ? companyBaseline + Math.round(company.size * 0.22) + V4_PAD.y : lay.h);
  const { w, h, r } = geom;
  const png = (s: { svg: string }): Promise<Buffer> => sharp(Buffer.from(s.svg)).png().toBuffer();

  const texts: OverlayOptions[] = [];
  for (const [i, t] of titles.entries()) texts.push({ input: await png(t), left: V4_PAD.x, top: lay.titleBaselines[i]! - t.baseline });
  texts.push({ input: await png(price), left: V4_PAD.x, top: lay.priceBaseline - price.baseline });
  texts.push({ input: await png(sub), left: V4_PAD.x, top: lay.subBaseline - sub.baseline });
  if (company) texts.push({ input: await png(company), left: V4_PAD.x, top: companyBaseline - company.baseline });

  const veil = typeof tint === 'number' ? tint : await tint(geom);

  // The glass's face, v3's: the white veil, a sheen from the top, a rim brighter at the top and bottom edges.
  const glass = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
  <defs>
    <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.95"/>
      <stop offset="0.5" stop-color="#ffffff" stop-opacity="0.38"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0.75"/>
    </linearGradient>
    <linearGradient id="sheen" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.55"/>
      <stop offset="0.42" stop-color="#ffffff" stop-opacity="0.08"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="${w}" height="${h}" rx="${r}" fill="#ffffff" fill-opacity="${veil}"/>
  <rect x="0" y="0" width="${w}" height="${h}" rx="${r}" fill="url(#sheen)"/>
  <rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="${r - 1}" fill="none" stroke="url(#rim)" stroke-width="2"/>
</svg>`);
  const face = join(dir, 'card-face.png');
  await sharp(glass).composite(texts).png().toFile(face);

  const mask = join(dir, 'card-mask.png');
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#000"/><rect width="${w}" height="${h}" rx="${r}" fill="#fff"/></svg>`)).greyscale().png().toFile(mask);

  // v3's soft, wide shadow, lower than the box: the glass floats above the picture.
  const pad = 90;
  const shadow = join(dir, 'card-shadow.png');
  // Composite first, blur after: sharp runs blur before composite, which would leave the shadow's edge hard.
  const slab = await sharp({ create: { width: w + 2 * pad, height: h + 2 * pad, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" fill="#0b1520" fill-opacity="0.32"/></svg>`), left: pad, top: pad + 18 }])
    .png()
    .toBuffer();
  await sharp(slab).blur(28).png().toFile(shadow);

  // Refraction at the rim, as v3: the picture bends a little near the edge.
  const maps = displacementMaps(w, h, r, 24, 9);
  const dx = join(dir, 'card-dx.png');
  const dy = join(dir, 'card-dy.png');
  await sharp(Buffer.from(maps.dx), { raw: { width: w, height: h, channels: 1 } }).png().toFile(dx);
  await sharp(Buffer.from(maps.dy), { raw: { width: w, height: h, channels: 1 } }).png().toFile(dy);

  // The bracket ⌜: its top and left strokes, square at the outer corner.
  const b = bracketV4(geom);
  const bracket = join(dir, 'card-bracket.png');
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${b.size}" height="${b.size}"><path d="M0 0H${b.size}V${V4_BRACKET.t}H${V4_BRACKET.t}V${b.size}H0Z" fill="${WHITE}"/></svg>`)).png().toFile(bracket);

  const sizes = { title: fit.size, price: price.size, sub: sub.size };
  writeFileSync(join(dir, 'card.json'), JSON.stringify({ format: 'v4', lines, geom, sizes, tint: veil }, null, 2));
  return { face, mask, shadow, shadowPad: pad, dx, dy, bracket, geom, sizes, titleLines: fit.lines, tint: veil };
}
