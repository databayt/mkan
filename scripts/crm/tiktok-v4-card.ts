/**
 * Card v4's stills (TIKTOK_CARD=v4), the news-caption look, made with sharp; tiktok-v2-pure.ts glassGraph lays the box on
 * the video exactly as it does v3's, and tiktok-v4-pure.ts withBracket adds the corner bracket outside it. Text is Geist
 * Bold as outlines (tiktok-v3-text.ts: sharp ignores fontfile). Geist is SIL OFL 1.1 (scripts/crm/assets/fonts).
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp, { type OverlayOptions } from 'sharp';

import { FONTS, type CardStills } from './tiktok-v2-card';
import type { CardGeom } from './tiktok-v2-pure';
import { V4_BOX, V4_BRACKET, V4_FILL, V4_PAD, V4_SIZES, type CardLinesV4, boxV4, bracketV4, fitTitle, layoutV4 } from './tiktok-v4-pure';
import { loadFont, textShape } from './tiktok-v3-text';

const BOLD = join(FONTS, 'Geist-Bold.ttf');
const WHITE = '#ffffff';

export interface CardStillsV4 extends CardStills {
  bracket: string;
  geom: CardGeom;
  sizes: { title: number; price: number; sub: number };
  titleLines: string[];
}

/** Writes card v4's stills into `dir` for these lines; returns their paths and the box's place on the frame. */
export async function cardStillsV4(dir: string, lines: CardLinesV4): Promise<CardStillsV4> {
  const font = loadFont(BOLD);
  const maxW = V4_BOX.w - 2 * V4_PAD.x;
  const widthAt = (size: number) => (s: string): number => textShape(font, s, { size, fill: WHITE }).w;

  const fit = fitTitle(lines.title, maxW, widthAt);
  const titles = fit.lines.map((t) => textShape(font, t, { size: fit.size, fill: WHITE, maxW }));
  const price = textShape(font, lines.price, { size: Math.min(V4_SIZES.price, fit.size), fill: WHITE, maxW });
  const sub = textShape(font, lines.sub, { size: V4_SIZES.sub, fill: WHITE, alpha: 0.85, maxW });
  if (titles.some((t) => t.w > maxW) || sub.size < V4_SIZES.subMin) throw new Error(`card v4: "${lines.title}" / "${lines.sub}" do not fit the box`);

  const lay = layoutV4({ titleLines: titles.length, titleSize: fit.size, priceSize: price.size, subSize: sub.size, cap: font.cap / font.upem });
  const geom = boxV4(lay.h);
  const { w, h, r } = geom;
  const png = (s: { svg: string }): Promise<Buffer> => sharp(Buffer.from(s.svg)).png().toBuffer();

  const texts: OverlayOptions[] = [];
  for (const [i, t] of titles.entries()) texts.push({ input: await png(t), left: V4_PAD.x, top: lay.titleBaselines[i]! - t.baseline });
  texts.push({ input: await png(price), left: V4_PAD.x, top: lay.priceBaseline - price.baseline });
  texts.push({ input: await png(sub), left: V4_PAD.x, top: lay.subBaseline - sub.baseline });

  const face = join(dir, 'card-face.png');
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" fill="${V4_FILL.color}" fill-opacity="${V4_FILL.opacity}"/></svg>`))
    .composite(texts)
    .png()
    .toFile(face);

  const mask = join(dir, 'card-mask.png');
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#000"/><rect width="${w}" height="${h}" rx="${r}" fill="#fff"/></svg>`)).greyscale().png().toFile(mask);

  // A faint, soft shadow: the reference box is flat, this only keeps it off a bright picture.
  const pad = 60;
  const shadow = join(dir, 'card-shadow.png');
  const slab = await sharp({ create: { width: w + 2 * pad, height: h + 2 * pad, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" fill="#000" fill-opacity="0.22"/></svg>`), left: pad, top: pad + 8 }])
    .png()
    .toBuffer();
  await sharp(slab).blur(18).png().toFile(shadow);

  // Flat glass: neutral displacement maps (128 = no shift), so the frost is a blur and nothing bends at the rim.
  const neutral = async (name: string): Promise<string> => {
    const f = join(dir, name);
    await sharp({ create: { width: w, height: h, channels: 3, background: { r: 128, g: 128, b: 128 } } }).greyscale().png().toFile(f);
    return f;
  };
  const dx = await neutral('card-dx.png');
  const dy = await neutral('card-dy.png');

  // The bracket ⌜: its top and left strokes, square at the outer corner.
  const b = bracketV4(geom);
  const bracket = join(dir, 'card-bracket.png');
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${b.size}" height="${b.size}"><path d="M0 0H${b.size}V${V4_BRACKET.t}H${V4_BRACKET.t}V${b.size}H0Z" fill="${WHITE}"/></svg>`)).png().toFile(bracket);

  const sizes = { title: fit.size, price: price.size, sub: sub.size };
  writeFileSync(join(dir, 'card.json'), JSON.stringify({ format: 'v4', lines, geom, sizes }, null, 2));
  return { face, mask, shadow, shadowPad: pad, dx, dy, bracket, geom, sizes, titleLines: fit.lines };
}
