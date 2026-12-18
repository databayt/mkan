/**
 * The rules of `pnpm tt:photos` (tiktok-photos.ts), with no files, network or database: which moments become
 * photos, their order, what the checks drop, when the run stops, and what a title and description may say.
 * Patterned on the 283 best-reviewed Airbnb homes in Kigali (rating >= 4.8, >= 10 reviews): never copied.
 */
import { ROOMS, type Room } from '../../src/lib/home-photos';
import { redactPublic } from '../../src/lib/redact';

/** Fewer good photos than this and the home is left exactly as it is. */
export const MIN_GOOD = 3;
/** The most moments composed for one home. */
export const MAX_SHOTS = 14;
export const TITLE_MAX = 50;
export const TEXT_MIN = 250;
export const TEXT_MAX = 1200;

export interface View { n: number; t: number; room: Room; keep: boolean; score: number; features: string[] }
export interface Labels { taken: boolean; views: View[] }

/** The JSON object inside a model's answer. Throws when there is none. */
export function jsonIn<T>(text: string): T {
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('the answer held no JSON');
  return JSON.parse(text.slice(a, b + 1)) as T;
}

/** The reader's labels, held to the frames it was shown. Anything malformed is not kept. */
export function parseLabels(text: string, shown: { n: number; t: number }[]): Labels {
  const raw = jsonIn<{ taken?: unknown; views?: unknown }>(text);
  const at = new Map(shown.map((s) => [s.n, s.t]));
  const seen = new Set<number>();
  const views: View[] = [];
  for (const v of Array.isArray(raw.views) ? (raw.views as Record<string, unknown>[]) : []) {
    const n = Number(v.n);
    if (!at.has(n) || seen.has(n)) continue;
    seen.add(n);
    const room = (ROOMS as readonly string[]).includes(String(v.room)) ? (v.room as Room) : null;
    const score = Math.max(0, Math.min(10, Number(v.score) || 0));
    views.push({
      n, t: at.get(n)!, room: room ?? 'detail', score,
      keep: v.keep === true && room !== null && score >= 4,
      features: Array.isArray(v.features) ? v.features.map(String).slice(0, 8) : [],
    });
  }
  return { taken: raw.taken === true, views };
}

const PER_ROOM: Record<Room, number> = { living: 4, dining: 1, kitchen: 3, bedroom: 5, bathroom: 3, hallway: 1, outside: 4, view: 1, detail: 1 };

/** The moments to compose: the best of each room first, then the next best, never more of one room than a listing shows. */
export function pickShots(views: View[], max = MAX_SHOTS): View[] {
  const by = new Map<Room, View[]>();
  for (const v of views.filter((x) => x.keep).sort((a, b) => b.score - a.score || a.t - b.t)) by.set(v.room, [...(by.get(v.room) ?? []), v]);
  const out: View[] = [];
  for (let round = 0; out.length < max && round < 5; round++) {
    for (const room of ROOMS) {
      const v = by.get(room)?.[round];
      if (v && round < PER_ROOM[room] && out.length < max) out.push(v);
    }
  }
  return out;
}

export interface Shot { room: Room; score: number; t: number; wide: boolean }
/** Airbnb's order: the best wide picture as the cover, then living, kitchen, bedrooms, bathrooms, outside, details. */
export function orderShots<T extends Shot>(shots: T[]): T[] {
  if (!shots.length) return [];
  const lead: Partial<Record<Room, number>> = { living: 2, outside: 1.5, view: 1, kitchen: 1, dining: 0.5, bedroom: 0.5 };
  // A corridor, a bathroom or a detail opens a listing only when there is nothing else.
  const coverWorth = (s: Shot) => s.score + (s.wide ? 2 : 0) + (lead[s.room] ?? -20);
  const cover = [...shots].sort((a, b) => coverWorth(b) - coverWorth(a) || a.t - b.t)[0]!;
  return [cover, ...shots.filter((s) => s !== cover).sort((a, b) => ROOMS.indexOf(a.room) - ROOMS.indexOf(b.room) || b.score - a.score)];
}

export interface PairVerdict { n: number; same: boolean; flaw: string | null; quality: number; room?: Room }
export function parsePairs(text: string, count: number): PairVerdict[] {
  const raw = jsonIn<{ photos?: Record<string, unknown>[] }>(text).photos ?? [];
  // A photo the checker did not answer for is not good: the checks fail closed.
  return Array.from({ length: count }, (_, i) => {
    const r = raw.find((x) => Number(x.n) === i + 1);
    return r
      ? { n: i + 1, same: r.same === true, flaw: typeof r.flaw === 'string' && r.flaw.trim() && !/^(none|no|null)$/i.test(r.flaw.trim()) ? r.flaw.trim() : null, quality: Number(r.quality) || 0, ...((ROOMS as readonly string[]).includes(String(r.room)) ? { room: r.room as Room } : {}) }
      : { n: i + 1, same: false, flaw: 'not checked', quality: 0 };
  });
}

/** Why a finished photo is dropped, or null. `distance` is the dHash distance between the footage and the photo. */
export function dropReason(p: { text: string[]; distance: number; verdict: PairVerdict }): string | null {
  if (p.text.length) return 'text-on-photo';
  if (p.distance > 14) return 'changed';
  if (!p.verdict.same) return 'not-the-footage';
  if (p.verdict.flaw) return 'flaw';
  if (p.verdict.quality < 6) return 'weak';
  return null;
}

/** Readable words on a finished photo. Nothing is allowed: a number on a wall is dropped with the broker's. */
export function readable(boxes: { text?: string; conf: number; w: number; h: number }[]): string[] {
  return boxes
    .filter((b) => {
      const s = (b.text ?? '').replace(/[^\p{L}\p{N}]/gu, '');
      return (s.replace(/\D/g, '').length >= 5 && b.conf >= 0.3) || (s.length >= 3 && b.conf >= 0.5);
    })
    .map((b) => b.text!.trim());
}

export interface Facts { numbers: number[]; evidence: string }
/** Why a title and description may not be saved. Empty = they may. */
export function textProblems(t: { title: string; description: string }, f: Facts): string[] {
  const out: string[] = [];
  if (!t.title.trim() || t.title.length > TITLE_MAX) out.push('title-length');
  if (t.description.length < TEXT_MIN || t.description.length > TEXT_MAX) out.push('description-length');
  const all = `${t.title}\n${t.description}`;
  if (redactPublic(all) !== all) out.push('contact');
  if (/\b(tiktok|broker|agent|commission|whatsapp|call me|dm)\b/i.test(all)) out.push('off-page-words');
  if (/\b(per night|nightly|check-?in|check-?out|guests? favou?rite|superhost)\b/i.test(all)) out.push('nightly-words');
  // A number in words would pass the check below unseen.
  if (/\b(two|three|four|five|six|seven|eight|nine|ten)\b/i.test(all)) out.push('number in words: use digits');
  const known = new Set(f.numbers.map(Number));
  for (const m of f.evidence.matchAll(/\d[\d,.]*/g)) known.add(Number(m[0].replace(/[,.](?=\d{3}\b)/g, '').replace(/[.,]$/, '')));
  for (const m of all.matchAll(/\d[\d,.]*/g)) {
    const n = Number(m[0].replace(/[,.](?=\d{3}\b)/g, '').replace(/[.,]$/, ''));
    if (!known.has(n)) out.push(`number-${n}`);
  }
  return out;
}

/** The run stops when, after a fair start, more than half of the homes that had footage ended in failure. */
export function brake(done: { ok: boolean }[], start = 6): boolean {
  return done.length >= start && done.filter((d) => !d.ok).length * 2 > done.length;
}
