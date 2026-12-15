/**
 * Card v5's stills (TIKTOK_CARD=v5): a flat near-opaque white box and two transparent text layers, made with sharp;
 * tiktok-v5-pure.ts graphV5 lays them on the video. One font (Geist Bold as outlines, tiktok-v3-text.ts: sharp ignores
 * fontfile), one size for every line of both phases, ink #1a2530. The rent's franc sign is v3's rwf.png (francSign), drawn at
 * the figure's cap height. Geist is SIL OFL 1.1 (scripts/crm/assets/fonts).
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp, { type OverlayOptions } from 'sharp';

import type { PostRow } from './tiktok-post-pure';
import { FONTS } from './tiktok-v2-card';
import { BRAND, type CardGeom } from './tiktok-v2-pure';
import { francSign } from './tiktok-v3-card';
import { loadFont, textShape } from './tiktok-v3-text';
import { V5_BOX, V5_FILL, V5_SIGN_GAP, V5_TYPE, type FitV5, boxV5, fitV5, layoutV5 } from './tiktok-v5-pure';

const BOLD = join(FONTS, 'Geist-Bold.ttf');
const INK = BRAND.ink;

export interface CardStillsV5 {
  /** The flat box, the title's text and the facts' text: three transparent PNGs, each the box's size. */
  box: string;
  title: string;
  facts: string;
  geom: CardGeom;
  size: number;
  place: string;
  lines: FitV5['lines'];
}

interface Sign {
  png: Buffer;
  w: number;
  h: number;
}

/**
 * The franc sign's strokes are hairline next to Geist Bold's figures, so they are grown by `grow` px each side (blur, then a low
 * threshold on the alpha, then a touch of blur for a clean edge). The sign's size is unchanged: the result is cut back to w × h,
 * so it still stands on the baseline at the capitals' height.
 */
async function boldSign(s: Sign, grow: number): Promise<Sign> {
  const pad = Math.ceil(grow) + 2;
  const alpha = await sharp(s.png).extractChannel(3).extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0 } }).toBuffer();
  const fat = await sharp(alpha).blur(grow * 0.9 + 0.3).threshold(Math.round(255 / (grow + 1.6))).blur(0.5).toBuffer();
  const cut = await sharp(fat).extract({ left: pad, top: pad, width: s.w, height: s.h }).toBuffer();
  const png = await sharp({ create: { width: s.w, height: s.h, channels: 3, background: INK } }).joinChannel(cut).png().toBuffer();
  return { png, w: s.w, h: s.h };
}

/** Writes card v5's stills into `dir` for this home; returns their paths and the box's place on the frame. */
export async function cardStillsV5(dir: string, r: PostRow): Promise<CardStillsV5> {
  const font = loadFont(BOLD);
  const maxW = V5_BOX.w - 2 * V5_TYPE.padX;
  const cap = (size: number): number => Math.round((font.cap / font.upem) * size);
  const text = (s: string, size: number) => textShape(font, s, { size, fill: INK });
  // The franc sign is as tall as the figures' capitals; its width follows its own aspect.
  const signW = new Map<number, number>();
  const sign = async (size: number): Promise<Sign> => boldSign(await francSign(cap(size), INK), Math.max(1, size / 24));
  for (let size: number = V5_TYPE.start; size >= V5_TYPE.min; size -= 2) signW.set(size, (await sign(size)).w);
  const measure = (size: number, s: string, rent?: boolean): number => text(s, size).w + (rent ? signW.get(size)! + Math.round(size / 16) + Math.round(size * V5_SIGN_GAP) : 0);

  const fit = fitV5(r, measure, maxW);
  const { size, lines } = fit;
  const lay = layoutV5(size, cap(size));
  const geom = boxV5(lay.h);
  const { w, h, r: radius } = geom;
  const png = (s: { svg: string }): Promise<Buffer> => sharp(Buffer.from(s.svg)).png().toBuffer();
  const canvas = { create: { width: w, height: h, channels: 4 as const, background: { r: 0, g: 0, b: 0, alpha: 0 } } };

  const at = async (parts: { s: string; baseline: number }[]): Promise<OverlayOptions[]> => {
    const o: OverlayOptions[] = [];
    for (const p of parts) {
      const t = text(p.s, size);
      o.push({ input: await png(t), left: V5_TYPE.padX, top: p.baseline - t.baseline });
    }
    return o;
  };

  const boxFile = join(dir, 'card-box.png');
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${radius}" fill="#ffffff" fill-opacity="${V5_FILL}"/></svg>`)).png().toFile(boxFile);

  const titleFile = join(dir, 'card-title.png');
  await sharp(canvas).composite(await at([{ s: lines.title[0], baseline: lay.baseline1 }, { s: lines.title[1], baseline: lay.baseline2 }])).png().toFile(titleFile);

  // Facts: line 1 as text; line 2 the franc sign and the rent on one baseline, the sign standing on it at the capitals' height.
  const factsFile = join(dir, 'card-facts.png');
  const sg = await sign(size);
  // The text's own left bearing (the capital's side gap) is about size/16; the sign is cut flush, so it steps in by the same to share the edge.
  const signNudge = Math.round(size / 16);
  const rent = text(lines.facts.rent, size);
  const factsParts = await at([{ s: lines.facts.top, baseline: lay.baseline1 }]);
  factsParts.push({ input: sg.png, left: V5_TYPE.padX + signNudge, top: lay.baseline2 - sg.h });
  factsParts.push({ input: await png(rent), left: V5_TYPE.padX + signNudge + sg.w + Math.round(size * V5_SIGN_GAP), top: lay.baseline2 - rent.baseline });
  await sharp(canvas).composite(factsParts).png().toFile(factsFile);

  writeFileSync(join(dir, 'card.json'), JSON.stringify({ format: 'v5', lines, geom, size }, null, 2));
  return { box: boxFile, title: titleFile, facts: factsFile, geom, size, place: lines.place, lines };
}
