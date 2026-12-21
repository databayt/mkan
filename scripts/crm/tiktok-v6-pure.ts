/**
 * Card v6 (TIKTOK_CARD=v6, databayt/mkan#174): one still banner (Abdout, 12-21). A flat light box that stays the same from
 * 0.6 s to the end: the home's type and area on the first line, then beds, baths and the rent on one line. "RWF" is written
 * in letters (no drawn franc sign). The box is as wide as its words need, lower and further right than v5, with rounder corners.
 * Everything here is arithmetic and wording: no fonts, no sharp, no ffmpeg (tiktok-v6-card.ts draws it).
 */
import { type PostRow } from './tiktok-post-pure';
import { type CardGeom, SAFE, formatRwfShort } from './tiktok-v2-pure';
import { bedBathV5, placesV5 } from './tiktok-v5-pure';

/** The box: left edge, the widest right edge (TikTok's buttons start after it), corner radius, and its bottom edge on the 1920 frame. */
export const V6_BOX = { x: 84, right: SAFE.right, r: 32, bottom: 1500 } as const;
/** `title` is the first line's size, `facts` the second's; both shrink together, in steps of 2, down to `min` for the facts. */
export const V6_TYPE = { title: 56, facts: 46, min: 38, padX: 40, padY: 32 } as const;
export const V6_FILL = 0.94;
export const V6_TIME = { inAt: 0.6, inFor: 0.4 } as const;

/** The ad's own words say the house has its own compound or gate. "Villa" in our data is any house, so the type alone never says it. */
export const saysCompound = (text: string | null | undefined): boolean =>
  /\b(?:self[- ]?compound|(?:own|private|standalone|stand[- ]alone) (?:compound|gate)|in (?:its|a) own compound|stand[- ]?alone|igipangu cyayo|yonyine mu gipangu|inzu yigenga)\b/i.test(text ?? '');

/** The type as Kigali says it. */
export function typeV6(r: Pick<PostRow, 'propertyType' | 'bedrooms' | 'compound'>): string {
  switch (r.propertyType) {
    case 'Apartment':
      return r.bedrooms === 0 ? 'Studio' : 'Apartment';
    case 'Rooms':
      return 'Room';
    case 'Tinyhouse':
      return 'Studio';
    case 'Villa':
    case 'Townhouse':
    case 'Cottage':
      return r.compound ? 'Self-compound' : 'House';
    default:
      return 'Home';
  }
}

export interface LinesV6 {
  place: string;
  /** ["Apartment in Gikondo"], or split: ["Apartment", "Gikondo"] */
  title: string[];
  /** "2 bed · 1 bath · RWF 150K/mo" */
  facts: string;
}

/** What the card says. Throws without a rent: a card with "0/mo" must not go out. */
export function linesV6(r: PostRow, place: string, split = false): LinesV6 {
  if (!r.priceMonth || r.priceMonth <= 0) throw new Error(`card v6: ${r.code ?? r.id} has no monthly rent`);
  return { place, title: split ? [typeV6(r), place] : [`${typeV6(r)} in ${place}`], facts: [bedBathV5(r), `RWF ${formatRwfShort(r.priceMonth)}/mo`].filter(Boolean).join(' · ') };
}

export interface FitV6 {
  title: number;
  facts: number;
  lines: LinesV6;
  /** The widest line, px. */
  w: number;
}

/** The largest sizes at which both lines fit `maxW`; a place too long at the floor gives way to the district, then "Kigali". */
export function fitV6(r: PostRow, measure: (size: number, text: string) => number, maxW: number, split = false): FitV6 {
  for (const place of placesV5(r)) {
    const lines = linesV6(r, place, split);
    for (let facts: number = V6_TYPE.facts; facts >= V6_TYPE.min; facts -= 2) {
      const title = Math.round((facts * V6_TYPE.title) / V6_TYPE.facts);
      const w = Math.max(...lines.title.map((t) => measure(title, t)), measure(facts, lines.facts));
      if (w <= maxW) return { title, facts, lines, w };
    }
  }
  throw new Error(`card v6: ${r.code ?? r.id} does not fit the box even at ${V6_TYPE.min} px`);
}

/** Baselines from the box top, and the even height (the reel is 4:2:0). `capT` and `capF` are the capital heights of the title and the facts. */
export function layoutV6(capT: number, capF: number, titles = 1): { title: number[]; facts: number; h: number } {
  const title = Array.from({ length: titles }, (_, i) => V6_TYPE.padY + capT + i * Math.round(capT * 1.75));
  const facts = title[titles - 1]! + Math.round(capF * 0.85) + capF;
  const h = facts + V6_TYPE.padY + 2;
  return { title, facts, h: h + (h % 2) };
}

/** The box on the frame for a text `textW` wide and a height `h`; every edge is even. */
export function boxV6(textW: number, h: number): CardGeom {
  const w = Math.min(V6_BOX.right - V6_BOX.x, Math.ceil(textW) + 2 * V6_TYPE.padX);
  const he = h + (h % 2);
  return { x: V6_BOX.x, y: V6_BOX.bottom - he, w: w - (w % 2), h: he, r: V6_BOX.r, inAt: V6_TIME.inAt, inFor: V6_TIME.inFor, rise: 0 };
}

/** The ffmpeg graph ([0:v] → [v]): input 1 is the whole card, a looped still that fades in once and stays. */
export const graphV6 = (box: CardGeom): string =>
  `[1:v]format=rgba,fade=t=in:st=${box.inAt}:d=${box.inFor}:alpha=1[c];[0:v][c]overlay=x=${box.x}:y=${box.y}:shortest=1,format=yuv420p[v]`;
