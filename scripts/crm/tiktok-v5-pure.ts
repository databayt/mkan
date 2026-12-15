/**
 * Card v5 (TIKTOK_CARD=v5): the Airbnb-style banner (Abdout, 12-15). A flat light box, 760 px wide, its bottom edge on TikTok's
 * safe line, with ONE font size and ONE weight on two lines: first the title ("Furnished home / in Gikondo"), then, from about
 * 3.5 s to the end, the facts ("2 bed · 1 bath / R₣ 150K/mo"). The box is the same in both phases and never blinks: only the
 * text crossfades. No bracket, sheen, rim, shadow or lens, so nothing here depends on the picture under it.
 * Everything here is arithmetic and wording: no fonts, no sharp, no ffmpeg (tiktok-v5-card.ts draws it).
 */
import { type PostRow, kindEn } from './tiktok-post-pure';
import { type CardGeom, SAFE, formatRwfShort, placeName } from './tiktok-v2-pure';

/** Box: 760 wide at x 64 (the v4 left edge), corner radius 22. Height follows the type size; the bottom edge is SAFE.bottom. */
export const V5_BOX = { x: 64, w: 760, r: 22 } as const;
/** One size for every line of both phases: from `start` down to `min` (steps of 2) when a place name is long. `padX` is the text's inset. */
export const V5_TYPE = { start: 56, min: 44, padX: 40 } as const;
/** The box's white, near-opaque: dark ink holds over a bright or a dark picture without measuring either. */
export const V5_FILL = 0.94;
/** The gap between the franc sign and its figure, as a fraction of the type size. */
export const V5_SIGN_GAP = 0.2;
/** Timing: the box and the title come in at `inAt` over `inFor`; the facts replace the title at `switchAt` over `swapFor`. */
export const V5_TIME = { inAt: 0.6, inFor: 0.4, switchAt: 3.5, swapFor: 0.4, halfBelow: 7 } as const;

export interface TimingV5 {
  inAt: number;
  inFor: number;
  /** When the title starts to give way to the facts. */
  switchAt: number;
  swapFor: number;
}

/**
 * When things happen on a clip of `dur` seconds: the title fades in at 0.6 s, the facts take over at 3.5 s; a clip under 7 s
 * switches at half its length. Never before the title is fully in, and the crossfade always ends before the clip does,
 * so a very short clip still shows the facts (and a clip too short for either shows what there is: nothing is NaN).
 */
export function timingV5(dur: number): TimingV5 {
  const d = Number.isFinite(dur) && dur > 0 ? dur : 0;
  const { inAt, inFor, switchAt, swapFor, halfBelow } = V5_TIME;
  const want = d < halfBelow ? d / 2 : switchAt;
  const at = Math.max(inAt + inFor, want);
  const swap = Math.max(0.04, Math.min(swapFor, d - at));
  const r = (n: number): number => Math.round(n * 100) / 100;
  return { inAt, inFor, switchAt: r(at), swapFor: r(swap) };
}

export interface LinesV5 {
  /** The place the card names: the area, or the district or "Kigali" when the area does not fit. */
  place: string;
  /** Phase 1: "Furnished home" / "in Gikondo". */
  title: [string, string];
  /** Phase 2: "2 bed · 1 bath" (or the place when the listing has neither) and the rent "150K/mo" (the franc sign is drawn before it). */
  facts: { top: string; rent: string };
}

/** The places a card may name, most specific first: the area, the district, "Kigali" (title-cased, no repeats). */
export function placesV5(r: Pick<PostRow, 'area' | 'district'>): string[] {
  const all = [r.area, r.district, 'Kigali'].map((s) => placeName(s?.trim() ?? '')).filter(Boolean);
  return [...new Set(all)];
}

/**
 * The first title line: only what the data says. "Furnished home" when the listing is known to be furnished; a room is a
 * "Room" (the kind is in our data); everything else is a plain "Home for rent". Never apartment, villa, bright or cosy.
 */
export function titleTopV5(r: Pick<PostRow, 'furnished' | 'propertyType'>): string {
  const room = kindEn(r) === 'room';
  if (r.furnished === true) return room ? 'Furnished room' : 'Furnished home';
  return room ? 'Room for rent' : 'Home for rent';
}

/** "2 bed · 1 bath": singular words always, a missing (or zero) number left out; '' when the listing has neither. */
export function bedBathV5(r: Pick<PostRow, 'bedrooms' | 'bathrooms'>): string {
  return [r.bedrooms ? `${r.bedrooms} bed` : '', r.bathrooms ? `${r.bathrooms} bath` : ''].filter(Boolean).join(' · ');
}

/** What card v5 says for a home and a chosen place. Throws without a rent: a card with "0/mo" must not go out. */
export function linesV5(r: PostRow, place: string): LinesV5 {
  if (!r.priceMonth || r.priceMonth <= 0) throw new Error(`card v5: ${r.code ?? r.id} has no monthly rent`);
  return { place, title: [titleTopV5(r), `in ${place}`], facts: { top: bedBathV5(r) || place, rent: `${formatRwfShort(r.priceMonth)}/mo` } };
}

/** The width of `text` at `size` px; `rent` is the rent line, whose franc sign is drawn before the figure. */
export type MeasureV5 = (size: number, text: string, rent?: boolean) => number;

export interface FitV5 {
  size: number;
  lines: LinesV5;
}

/**
 * The one type size for both phases. The area is tried at 56, 54 … down to the 44 floor; if it still does not fit
 * (any line of either phase wider than `maxW`), the district, then "Kigali". Throws only if even "Kigali" at the floor is too wide.
 */
export function fitV5(r: PostRow, measure: MeasureV5, maxW: number): FitV5 {
  for (const place of placesV5(r)) {
    const lines = linesV5(r, place);
    for (let size: number = V5_TYPE.start; size >= V5_TYPE.min; size -= 2) {
      const widths = [lines.title[0], lines.title[1], lines.facts.top].map((t) => measure(size, t)).concat(measure(size, lines.facts.rent, true));
      if (Math.max(...widths) <= maxW) return { size, lines };
    }
  }
  throw new Error(`card v5: ${r.code ?? r.id} does not fit the box even at ${V5_TYPE.min} px`);
}

export interface LayoutV5 {
  /** Baselines (px from the box top) of line 1 and line 2. */
  baseline1: number;
  baseline2: number;
  /** The box height (even). */
  h: number;
}

/**
 * Vertical layout by baselines, for the capital height `cap` (px): the capitals of line 1 sit `pad` under the box top, line 2's
 * baseline `pitch` under line 1's, and the same `pad` plus the descenders' share under that, so the block is centred by what
 * the eye sees (capitals to baseline), not by the line boxes. The height is rounded up to even: the reel is 4:2:0.
 */
export function layoutV5(size: number, cap: number): LayoutV5 {
  const pad = Math.round(size * 0.62);
  const pitch = Math.round(size * 1.3);
  const baseline1 = pad + cap;
  const baseline2 = baseline1 + pitch;
  const h = baseline2 + pad + Math.round(size * 0.08);
  return { baseline1, baseline2, h: h + (h % 2) };
}

/**
 * The box on the frame for a height `h`: x fixed, bottom edge on SAFE.bottom (1440). Both are even, so the top is too, and the
 * same box serves both phases. `inAt` / `inFor` are the fade-in; `rise` is 0: the box does not move.
 */
export function boxV5(h: number): CardGeom {
  const he = h + (h % 2);
  return { x: V5_BOX.x, y: SAFE.bottom - he, w: V5_BOX.w, h: he, r: V5_BOX.r, inAt: V5_TIME.inAt, inFor: V5_TIME.inFor, rise: 0 };
}

/**
 * The ffmpeg graph ([0:v] → [v]). Inputs after the video (input 0), each a looped still the size of the box: 1 the flat box
 * (white, rounded), 2 the title's text, 3 the facts' text (transparent PNGs). The box fades in once and stays; the title
 * fades in with it, then out while the facts fade in. Only the text crossfades: the box is its own layer, so it never blinks.
 */
export function graphV5(box: CardGeom, t: TimingV5): string {
  const { x, y } = box;
  const fade = (st: number, d: number, dir: 'in' | 'out'): string => `fade=t=${dir}:st=${st}:d=${d}:alpha=1`;
  return [
    `[1:v]format=rgba,${fade(t.inAt, t.inFor, 'in')}[bx]`,
    `[2:v]format=rgba,${fade(t.inAt, t.inFor, 'in')},${fade(t.switchAt, t.swapFor, 'out')}[t1]`,
    `[3:v]format=rgba,${fade(t.switchAt, t.swapFor, 'in')}[t2]`,
    `[0:v][bx]overlay=x=${x}:y=${y}:shortest=1[b1]`,
    `[b1][t1]overlay=x=${x}:y=${y}:shortest=1[b2]`,
    `[b2][t2]overlay=x=${x}:y=${y}:shortest=1,format=yuv420p[v]`,
  ].join(';');
}
