/**
 * Card v4 (TIKTOK_CARD=v4): the reference banner's place (Abdout's Sky News frame, 12-09: a box in the lower middle with a
 * white corner bracket on its top-left outside corner, bold text start-aligned inside) in Apple's Liquid Glass (12-10):
 * v3's frosted white veil, sheen, bright rim, refraction and soft shadow, with dark ink text.
 * Everything here is arithmetic and wording: no fonts, no sharp, no ffmpeg (tiktok-v4-card.ts draws it).
 */
import { type PostRow, waChatLink } from './tiktok-post-pure';
import { type CardGeom, FRAME, SAFE, cardLinesV3, formatRwfShort, glassGraph } from './tiktok-v2-pure';

/** The veil's opacity when nothing under the box was measured (previews of a single still pass their own). */
export const V4_TINT_DEFAULT = 0.62;
export const V4_PAD = { x: 40, y: 34 } as const;
/** Box: 864 wide, x 64..928 (inside SAFE.left/right with room for the bracket), corner radius 22. Height follows the text. */
export const V4_BOX = { x: 64, w: 864, r: 22, centre: 0.64 } as const;
export const V4_SIZES = { title: 68, price: 64, sub: 40, titleMin: 52, subMin: 32, company: 24 } as const;
/** The bracket: two strokes `t` thick and `arm` long (measured from the outer corner), their inner edges `gap` outside the box. */
export const V4_BRACKET = { t: 11, arm: 44, gap: 6 } as const;

export interface CardLinesV4 {
  /** "3-bedroom apartment, Rebero" (wrapped to two lines at most by the layout) */
  title: string;
  /** "RF 1.33M / month" */
  price: string;
  /** "WhatsApp chat only · 0780 984 777 · No. 44" */
  sub: string;
  /** The faint trust line under it (companyCardLine, as on v3 since 12-08); null or absent = none */
  company?: string | null;
}

/** "+250 780 984 777" → "0780 984 777": the number as it is dialled at home, the way people copy it. */
export function localPhone(whatsapp: string): string {
  const pretty = waChatLink(whatsapp);
  return pretty.startsWith('+250 ') ? `0${pretty.slice(5)}` : pretty;
}

/**
 * What card v4 says. The title is v3's ("3-bedroom apartment in Rebero") with the comma a headline uses; the facts line
 * is dropped (the bedrooms are already in the title). The code stays on the card: viewers send it.
 */
export function cardLinesV4(r: PostRow, whatsapp: string, code?: string): CardLinesV4 {
  const v3 = cardLinesV3(r, whatsapp, code);
  const sub = [whatsapp ? 'WhatsApp chat only' : 'Chat only', whatsapp ? localPhone(whatsapp) : '', v3.code].filter(Boolean).join(' · ');
  return { title: v3.title.replace(' in ', ', '), price: `RF ${formatRwfShort(r.priceMonth ?? 0)} / month`, sub, company: v3.company };
}

/** Greedy-free wrap: one line if it fits, else the two-line split with the narrowest widest line; null if no split fits `maxW`. */
export function wrapTitle(text: string, maxW: number, width: (s: string) => number): string[] | null {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  if (width(words.join(' ')) <= maxW) return [words.join(' ')];
  let best: { lines: string[]; w: number } | null = null;
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const w = Math.max(...lines.map(width));
    if (w <= maxW && (!best || w < best.w)) best = { lines, w };
  }
  return best?.lines ?? null;
}

/** The title at the largest size from `from` down to `min` (steps of 2) at which it takes at most two lines inside `maxW`. Last resort: `min` on as many lines as the split gives, even if it overflows (the caller's width check then fails loudly). */
export function fitTitle(text: string, maxW: number, widthAt: (size: number) => (s: string) => number, from: number = V4_SIZES.title, min: number = V4_SIZES.titleMin): { size: number; lines: string[] } {
  for (let size = from; size >= min; size -= 2) {
    const lines = wrapTitle(text, maxW, widthAt(size));
    if (lines) return { size, lines };
  }
  return { size: min, lines: [text] };
}

export interface LayoutV4 {
  /** Baselines (px from the box top) of each title line, then the price, then the sub line. */
  titleBaselines: number[];
  priceBaseline: number;
  subBaseline: number;
  /** The box height. */
  h: number;
}

/**
 * Vertical layout by baselines. Leading is tight (1.08 × size between title lines); the price sits 1.2 × its size below the
 * last title line, the sub line 0.62 × its size more than its own cap height below the price. `cap` is the capital height
 * as a fraction of the em (Geist: 0.71).
 */
export function layoutV4(o: { titleLines: number; titleSize: number; priceSize: number; subSize: number; cap: number }): LayoutV4 {
  const t0 = V4_PAD.y + Math.round(o.titleSize * o.cap);
  const titleBaselines = Array.from({ length: o.titleLines }, (_, i) => t0 + Math.round(i * o.titleSize * 1.08));
  const priceBaseline = titleBaselines[titleBaselines.length - 1]! + Math.round(o.priceSize * 1.2);
  const subBaseline = priceBaseline + Math.round(o.subSize * o.cap) + Math.round(o.subSize * 0.62);
  const h = subBaseline + Math.round(o.subSize * 0.22) + V4_PAD.y; // the sub line's descenders, then the padding
  return { titleBaselines, priceBaseline, subBaseline, h };
}

/**
 * The box on the frame for a height `h`: horizontally fixed, centred at 64% of the height, never lower than TikTok's caption
 * area. Height and top are even: the reel is 4:2:0, so ffmpeg's crop of the frosted picture rounds an odd size down and
 * the displacement maps (drawn at the box's size) no longer match it (12-10: every v4 render failed on a 249 px box).
 */
export function boxV4(layoutH: number): CardGeom {
  const h = layoutH + (layoutH % 2);
  const centre = Math.round(FRAME.h * V4_BOX.centre);
  let y = Math.min(Math.round(centre - h / 2), SAFE.bottom - h);
  y -= y % 2;
  return { x: V4_BOX.x, y, w: V4_BOX.w, h, r: V4_BOX.r, inAt: 0.6, inFor: 0.4, rise: 20 };
}

/** The bracket's still: where it goes on the frame (its top-left) and its size; its strokes are the top and left edges of that square. */
export function bracketV4(box: Pick<CardGeom, 'x' | 'y'>): { x: number; y: number; size: number; t: number } {
  const { t, arm, gap } = V4_BRACKET;
  return { x: box.x - gap - t, y: box.y - gap - t, size: arm, t };
}

/**
 * glassGraph (the picture frosted inside the box, the face laid on, rounded, faded in) plus the bracket as one more input,
 * which rises and fades in with the box. `bracket` is the ffmpeg input index of the bracket's still.
 */
export function withBracket(graph: string, bracket: number, box: CardGeom): string {
  const { inAt, inFor, rise } = box;
  const b = bracketV4(box);
  const dir = rise < 0 ? '-' : '+';
  const mag = Math.abs(rise);
  const end = ',format=yuv420p[v]';
  if (!graph.endsWith(end)) throw new Error('glassGraph no longer ends in [v]; card v4 cannot add its bracket');
  return [
    `${graph.slice(0, -end.length)}[vc]`,
    `[${bracket}:v]format=rgba,fade=t=in:st=${inAt}:d=${inFor}:alpha=1[br]`,
    `[vc][br]overlay=x=${b.x}:y='${b.y}${dir}${mag}*max(0\\,1-(t-${inAt})/${inFor})':eval=frame:shortest=1,format=yuv420p[v]`,
  ].join(';');
}

/**
 * The whole v4 graph. ffmpeg inputs after the video (input 0), each a looped still: 1 shadow, 2 dx, 3 dy, 4 mask, 5 face, 6 bracket.
 * The glass is v3's: the frost and the colour lift behind the box are glassGraph's v3 settings (sigma 16, sat 1.25, bright 0.04).
 */
export const graphV4 = (shadowPad: number, box: CardGeom): string =>
  withBracket(glassGraph({ shadow: 1, dx: 2, dy: 3, mask: 4, face: 5, shadowPad, sat: 1.25, bright: 0.04 }, box), 6, box);
