/**
 * Card v3's stills (lever 12, TIKTOK_CARD=v3), made with sharp; tiktok-v2-pure.ts glassGraph lays them on the video
 * exactly as it does the v2 card. The look is Apple's Liquid Glass, Clear / Light: a frosted WHITE veil over the
 * blurred picture, a thin bright rim, a soft wide shadow and a sheen across the top. The ink is dark (#1a2530).
 *
 * Layout mirrors the listing page's title block (mobile-listing-details.tsx): the home as a title (Bricolage
 * Grotesque SemiBold), its facts under it (Figtree Medium, muted), then the rent with the Rwanda franc sign (R₣,
 * rwf.png used as a mask in the ink colour) and, at the right end of that row, the code in an accent pill. The
 * WhatsApp number joins the row only when it fits cleanly left of the pill. Fonts are SIL OFL 1.1 (scripts/crm/assets/fonts).
 */
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp, { type OverlayOptions } from 'sharp';

import { FONTS, type CardStills } from './tiktok-v2-card';
import { BRAND, CARD_V3, type CardGeom, type CardLinesV3, displacementMaps } from './tiktok-v2-pure';
import { loadFont, textShape, type TextShape } from './tiktok-v3-text';

const TITLE = join(FONTS, 'BricolageGrotesque-SemiBold.ttf');
const MEDIUM = join(FONTS, 'Figtree-Medium.ttf');
const SEMI = join(FONTS, 'Figtree-SemiBold.ttf');
const RWF = join(__dirname, 'assets', 'rwf.png');

/** A line of outlined text (tiktok-v3-text.ts) as a transparent PNG. */
const still = async (s: TextShape): Promise<Buffer> => sharp(Buffer.from(s.svg)).png().toBuffer();

/** The franc sign, tinted ink, `h` px tall at its own aspect: rwf.png's alpha is the mask (its own colour is never used). */
export async function francSign(h: number, color: string): Promise<{ png: Buffer; w: number; h: number }> {
  if (!existsSync(RWF)) throw new Error(`card sign missing: ${RWF}`);
  const alpha = await sharp(RWF).ensureAlpha().extractChannel(3).normalise().toBuffer();
  const tight = await sharp(alpha).threshold(40).trim().toBuffer({ resolveWithObject: true });
  const box = { left: -(tight.info.trimOffsetLeft ?? 0), top: -(tight.info.trimOffsetTop ?? 0), width: tight.info.width, height: tight.info.height };
  const w = Math.max(1, Math.round((box.width / box.height) * h));
  const mask = await sharp(alpha).extract(box).resize({ width: w, height: h, fit: 'fill' }).toBuffer();
  const png = await sharp({ create: { width: w, height: h, channels: 3, background: color } }).joinChannel(mask).png().toBuffer();
  return { png, w, h };
}

/** Writes card v3's stills into `dir` for these lines and this white-veil opacity; returns their paths. */
export async function cardStillsV3(dir: string, lines: CardLinesV3, tint: number, card: CardGeom = CARD_V3): Promise<CardStills & { sizes: Record<string, number>; contactShown: boolean }> {
  const { w, h, r } = card;
  const padX = 44;
  const maxW = w - 2 * padX;
  const ink = BRAND.ink;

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
  <rect x="0" y="0" width="${w}" height="${h}" rx="${r}" fill="#ffffff" fill-opacity="${tint}"/>
  <rect x="0" y="0" width="${w}" height="${h}" rx="${r}" fill="url(#sheen)"/>
  <rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="${r - 1}" fill="none" stroke="url(#rim)" stroke-width="2"/>
</svg>`);

  const fTitle = loadFont(TITLE);
  const fMed = loadFont(MEDIUM);
  const fSemi = loadFont(SEMI);
  const title = textShape(fTitle, lines.title, { size: 54, fill: ink, maxW });
  const details = lines.details ? textShape(fMed, lines.details, { size: 34, fill: ink, alpha: 0.74, maxW }) : null;
  const price = textShape(fSemi, lines.price, { size: 48, fill: ink, maxW: maxW - 330 });
  const code = textShape(fSemi, lines.code, { size: 30, fill: '#ffffff', maxW: 240 });
  const contact = lines.contact ? textShape(fMed, lines.contact, { size: 28, fill: ink, alpha: 0.66, maxW: 420 }) : null;
  const company = lines.company ? textShape(fMed, lines.company, { size: 24, fill: ink, alpha: 0.74, maxW }) : null;
  const sign = await francSign(price.cap, ink);
  const signGap = 12;
  const pillH = 56;
  const pillW = code.w + 44;
  const pill = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${pillW}" height="${pillH}"><rect width="${pillW}" height="${pillH}" rx="${pillH / 2}" fill="${BRAND.accent}"/></svg>`))
    .composite([{ input: await still(code), left: Math.round((pillW - code.w) / 2), top: Math.round(pillH / 2 + code.cap / 2 - code.baseline) }])
    .png()
    .toBuffer();
  const priceEnd = sign.w + signGap + price.w;
  const contactGap = 22;
  const contactX = maxW - pillW - contactGap - (contact?.w ?? 0);
  const contactShown = !!contact && contactX >= priceEnd + 28;

  // Vertical, by baselines: title, details, then the rent row (sign + price on one baseline, the pill centred on the capitals).
  // The block is centred in the card.
  const place = (t0: number): { yTitle: number; yDetails: number; yPrice: number; rowTop: number; yCompany: number; bottom: number } => {
    const yTitle = t0 + title.cap;
    const yDetails = details ? yTitle + 28 + Math.round(details.cap) : yTitle;
    const yPrice = yDetails + 32 + price.cap;
    const rowTop = Math.round(yPrice - price.cap / 2 - pillH / 2);
    const rowEnd = rowTop + pillH;
    const yCompany = company ? rowEnd + 18 + Math.round(company.cap) : rowEnd;
    return { yTitle, yDetails, yPrice, rowTop, yCompany, bottom: yCompany };
  };
  const t0 = Math.max(12, Math.round((h - place(0).bottom) / 2));
  const at = place(t0);
  const texts: OverlayOptions[] = [{ input: await still(title), left: padX, top: at.yTitle - title.baseline }];
  if (details) texts.push({ input: await still(details), left: padX, top: at.yDetails - details.baseline });
  texts.push(
    { input: sign.png, left: padX, top: at.yPrice - price.cap },
    { input: await still(price), left: padX + sign.w + signGap, top: at.yPrice - price.baseline },
    { input: pill, left: padX + maxW - pillW, top: at.rowTop },
  );
  if (contactShown && contact) texts.push({ input: await still(contact), left: padX + contactX, top: Math.round(at.yPrice - price.cap / 2 + contact.cap / 2 - contact.baseline) });

  if (company) texts.push({ input: await still(company), left: padX, top: at.yCompany - company.baseline });

  const face = join(dir, 'card-face.png');
  await sharp(glass).composite(texts).png().toFile(face);

  const mask = join(dir, 'card-mask.png');
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#000"/><rect width="${w}" height="${h}" rx="${r}" fill="#fff"/></svg>`)).greyscale().png().toFile(mask);

  // A soft, wide shadow, lower than the card: the card floats above the picture.
  const shadowPad = 90;
  const shadow = join(dir, 'card-shadow.png');
  // Composite first, blur after: sharp runs blur before composite, which would leave the shadow's edge hard.
  const slab = await sharp({ create: { width: w + 2 * shadowPad, height: h + 2 * shadowPad, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" fill="#0b1520" fill-opacity="0.32"/></svg>`), left: shadowPad, top: shadowPad + 18 }])
    .png()
    .toBuffer();
  await sharp(slab).blur(28).png().toFile(shadow);

  const maps = displacementMaps(w, h, r, 24, 9);
  const dx = join(dir, 'card-dx.png');
  const dy = join(dir, 'card-dy.png');
  await sharp(Buffer.from(maps.dx), { raw: { width: w, height: h, channels: 1 } }).png().toFile(dx);
  await sharp(Buffer.from(maps.dy), { raw: { width: w, height: h, channels: 1 } }).png().toFile(dy);

  const sizes = { title: title.size, details: details?.size ?? 0, price: price.size, code: code.size, company: company?.size ?? 0 };
  writeFileSync(join(dir, 'card.json'), JSON.stringify({ format: 'v3', lines, tint, sizes, contactShown }, null, 2));
  return { face, mask, shadow, shadowPad, dx, dy, sizes, contactShown };
}
