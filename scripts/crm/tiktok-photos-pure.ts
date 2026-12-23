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

/** The look at photos cut straight from the video. It is asked twice, and a person or a word either look sees refuses the photo. */
export const FRAME_PROMPT = (n: number) => `These ${n} pictures are photos cut from one walkthrough video of a home for monthly rent in Kigali. The number printed above each picture, 1 to ${n}, is its n: answer once for every one of them.
person = true if any human is visible, even tiny, partly cut, a hand, a shadow of a person or a reflection in a mirror or window.
words = true if any caption, phone number, price, logo or watermark is printed over the picture, or a smudge shows where one was wiped away. Letters on a real object in the room, such as an oven's brand, do not count.
collage = true for a split screen, a title card, a frame inside a frame, or two moments mixed into one.
room = what it mainly shows, one of: ${ROOMS.join(', ')}. outside = the building, yard, gate, parking, balcony; view = scenery seen from the home; a room seen through a doorway is not the room.
keep = true only if a professional property photographer would put it in the listing: a tenant can tell which space it is and see a fair part of it, level enough, sharp. false for mostly sky, bare floor, bare wall, ceiling, a door, a cupboard's inside or a corner. Empty rooms are normal: judge the space, not the furniture.
score = 0 to 10 as a listing photo (the whole room visible, light, depth).
same = the n of an earlier picture that shows the same room from nearly the same side, or null.
taken = true only if words on a picture say the home is already rented or taken.
Answer with JSON only: {"taken": false, "views": [{"n": 1, "room": "living", "person": false, "words": false, "collage": false, "keep": true, "score": 7, "same": null}]}`;

export interface FrameLook { taken: boolean; views: { n: number; room: Room; keep: boolean; score: number; same: number | null; why: string | null }[] }
/** Null when the answer does not cover every picture exactly once: it was counted some other way. */
export function parseFrames(text: string, count: number): FrameLook | null {
  const raw = jsonIn<{ taken?: unknown; views?: unknown }>(text);
  const rows = Array.isArray(raw.views) ? (raw.views as Record<string, unknown>[]) : [];
  if (rows.length !== count || new Set(rows.map((r) => Number(r.n))).size !== count) return null;
  const views = Array.from({ length: count }, (_, i) => rows.find((r) => Number(r.n) === i + 1));
  if (views.some((v) => !v)) return null;
  return {
    taken: raw.taken === true,
    views: views.map((v, i) => {
      const known = (ROOMS as readonly string[]).includes(String(v!.room));
      // Anything but a clear "false" counts as seen.
      const why = v!.person !== false ? 'person' : v!.words !== false ? 'words' : v!.collage !== false ? 'collage' : null;
      const same = Number(v!.same);
      return { n: i + 1, room: known ? (v!.room as Room) : 'detail', keep: v!.keep === true && known, score: Math.max(0, Math.min(10, Number(v!.score) || 0)), same: same >= 1 && same <= count && same !== i + 1 ? same : null, why };
    }),
  };
}

/** The photos a home came with: only a person or a way to reach the broker takes one off, never its looks. */
export const STILLS_PROMPT = (n: number) => `These ${n} pictures, in order 1 to ${n}, are photos of one home for rent. Answer once for every one.
person = true if a real human is visible (face, body, a presenter). A painting, a photo on a wall, a statue or a shadow does not count.
contact = true if a phone number, a WhatsApp number, an @handle or a person's name is printed over the picture. A website's faint watermark, a price or a caption such as "3 bedrooms" does not count.
Answer with JSON only: {"photos": [{"n": 1, "person": false, "contact": false}]}`;
/** For each photo, whether it must come off; null when the answer does not cover every photo once. */
export function parseStills(text: string, count: number): boolean[] | null {
  const rows = jsonIn<{ photos?: Record<string, unknown>[] }>(text).photos ?? [];
  const out = Array.from({ length: count }, (_, i) => rows.filter((r) => Number(r.n) === i + 1));
  return rows.length === count && out.every((r) => r.length === 1) ? out.map(([r]) => r!.person === true || r!.contact === true) : null;
}

export interface FramePick { n: number; room: Room; score: number }
/** The photos both looks accept, one per view, never more of one room than a listing shows; and what was refused, by reason. */
export function pickFrames(a: FrameLook, b: FrameLook): { picks: FramePick[]; dropped: Record<string, number> } {
  const dropped: Record<string, number> = {};
  const drop = (why: string) => void (dropped[why] = (dropped[why] ?? 0) + 1);
  const ok: (FramePick & { same: number[] })[] = [];
  a.views.forEach((x, i) => {
    const y = b.views[i]!;
    const score = (x.score + y.score) / 2;
    const why = x.why ?? y.why ?? ((x.keep || y.keep) && score >= 5 ? null : 'weak');
    if (why) return drop(why);
    // Two looks that name different rooms leave the photo without a claim.
    ok.push({ n: x.n, score, room: x.room === y.room ? x.room : 'detail', same: [x.same, y.same].filter((s): s is number => s != null) });
  });
  // Words on half of the photos are a mark over the whole video, often a see-through one: the rest carry it too, only fainter.
  if ((dropped.words ?? 0) >= 4 && dropped.words! * 2 >= a.views.length) return { picks: [], dropped: { ...dropped, words: dropped.words! + ok.length } };
  const picks: FramePick[] = [];
  const used = new Map<Room, number>();
  const twin = (p: (typeof ok)[number], q: { n: number }) => p.same.includes(q.n) || !!ok.find((o) => o.n === q.n)?.same.includes(p.n);
  for (const p of [...ok].sort((x, y) => y.score - x.score || x.n - y.n)) {
    const n = used.get(p.room) ?? 0;
    // Two looks that disagree on a room file it under detail, so that name is not held to one photo here.
    if (picks.some((q) => twin(p, q)) || n >= (p.room === 'detail' ? 3 : PER_ROOM[p.room]) || picks.length >= MAX_SHOTS) drop('repeat');
    else {
      used.set(p.room, n + 1);
      picks.push({ n: p.n, room: p.room, score: p.score });
    }
  }
  return { picks, dropped };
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

/** The second look: each finished photo beside its frame. */
export const PAIR_PROMPT = (n: number) => `${n} pictures, numbered 1 to ${n}. Each has two halves with a white bar between them: on the LEFT the original video frame, on the RIGHT the listing photo made from it. The photo may be cropped, brighter, sharper, and wider than the frame (its sides come from other moments of the same video). The words, prices, numbers and logos printed over the frame should be gone: their absence is right, never a fault.
Give exactly one answer for each picture, ${n} in all. Judge the right half as a tenant scrolling on a phone sees it.
same = false if any door, window, wall, fixture, furniture, stain, crack or view that is visible in the frame and inside the photo's crop was removed, added, moved or changed. Parts beyond the frame's edges are not a change.
flaw = what looks broken in the photo, or null: a cut or doubled object, a floor line, ceiling edge or beam that breaks and continues higher or lower, a smudge where words used to be, leftover letters, a person.
flawSize = "none", "small" (you have to search for it, or you are not sure) or "big" (a tenant sees it at first glance and would doubt the photo).
quality = 1 to 10 as a rental listing photo a tenant would choose a home by. 5 or less when it mostly shows a bare corner, a wall, tiles, a door or a ceiling, or looks soft or smeared. 6 when the room is clear to see. 7 or more when the space is clear and well framed. An empty, plain or untidy home is not a worse photo.
room = what the listing photo mainly shows, one of: ${ROOMS.join(', ')}. A kitchen needs a counter, sink or cupboards in the picture; a room seen through a doorway is not the room.
Answer with JSON only: {"photos": [{"n": 1, "same": true, "flaw": null, "flawSize": "none", "quality": 7, "room": "living"}]}`;

export interface PairVerdict { n: number; same: boolean; flaw: string | null; quality: number; room?: Room; rooms?: Room[] }
export function parsePairs(text: string, count: number): PairVerdict[] {
  const all = jsonIn<{ photos?: Record<string, unknown>[] }>(text).photos ?? [];
  // More or fewer answers than photos means they were counted some other way, so no answer can be trusted.
  const raw = all.length === count ? all : [];
  // A photo the checker did not answer for is not good: the checks fail closed.
  return Array.from({ length: count }, (_, i) => {
    const r = raw.find((x) => Number(x.n) === i + 1);
    return r
      ? { n: i + 1, same: r.same === true, flaw: r.flawSize !== 'small' && typeof r.flaw === 'string' && r.flaw.trim() && !/^(none|no|null)$/i.test(r.flaw.trim()) ? r.flaw.trim() : null, quality: Number(r.quality) || 0, ...((ROOMS as readonly string[]).includes(String(r.room)) ? { room: r.room as Room } : {}) }
      : { n: i + 1, same: false, flaw: 'not checked', quality: 0 };
  });
}

/** Two looks at the same photos: a fault either one sees stands, and one harsh or kind mark does not decide alone. */
export function bothLooks(a: PairVerdict[], b: PairVerdict[]): PairVerdict[] {
  return a.map((x, i) => {
    const y = b[i]!;
    return { n: x.n, same: x.same && y.same, flaw: x.flaw ?? y.flaw, quality: (x.quality + y.quality) / 2, ...(x.room && x.room === y.room ? { room: x.room } : { rooms: [x.room, y.room].filter((r): r is Room => !!r) }) };
  });
}

/** The room a photo is filed under: what both looks saw, else the first label if one look agrees, else no claim at all. */
export const filedAs = (v: PairVerdict, label: Room): Room => v.room ?? (v.rooms?.includes(label) ? label : 'detail');

/**
 * The last look, one photo to a question. Asked about a whole set at once the checker passed smeared walls at 6 and 7
 * of 10; asked about one, it stopped 10 of 12 that a person had refused (2026-12-18).
 */
export const ALONE_PROMPT = `One photo from a rental listing, made from a phone video. Look at it as a picky photo editor at 100% size. First describe in one sentence the worst area of the picture.
smeared = true if any large area (a wall, ceiling, cupboards, tiles, greenery) has lost its form: smudged blotches, edges of walls or ceilings that melt away or double, tiles or objects drawn out into streaks, painted-looking patches. Plain clean walls, strong sun, dull light and slightly soft detail are not smears.
room = true if a tenant can tell what room or part of the home this is and see a fair part of it. false for a bare corner, mostly a door, a wall, a ceiling or a close view of tiles or glass.
Answer with JSON only: {"worst": "...", "smeared": false, "room": true}`;

/** Why the last look refuses a photo, or null. Anything but a clear yes refuses it. */
export function aloneProblem(text: string): string | null {
  let a: { smeared?: unknown; room?: unknown };
  try {
    a = jsonIn(text);
  } catch {
    return 'not checked';
  }
  if (a.smeared !== false) return 'smeared';
  return a.room === true ? null : 'no-room';
}

/** Degrees the walls may still lean once straightened: Airbnb asks for a neutral position, no lens tilted up or down. */
export const LEAN_MAX = 2.5;
/** Why a finished photo is dropped, or null. `distance` is the dHash distance between the footage and the photo. */
export function dropReason(p: { text: string[]; distance: number; verdict: PairVerdict; lean?: number | null; strict?: boolean }): string | null {
  if (p.text.length) return 'text-on-photo';
  if (p.distance > 14) return 'changed';
  if (!p.verdict.same) return 'not-the-footage';
  if (p.verdict.flaw) return 'flaw';
  if (p.lean != null && p.lean > LEAN_MAX) return 'leaning';
  if (p.verdict.quality < (p.strict ? 6 : 5.5)) return 'weak';
  return null;
}

export interface Words { text: string; from: number; to: number; frames: number }
/** The written lines of a video from its frames' text boxes, each once with the frames it was up, longest-held first. */
export function wordsOf(frames: { text?: string; conf: number }[][]): Words[] {
  const by = new Map<string, Words>();
  frames.forEach((boxes, i) => {
    for (const b of boxes) {
      const text = (b.text ?? '').trim();
      const key = text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      if (b.conf < 0.5 || key.length < 3) continue;
      const w = by.get(key);
      if (!w) by.set(key, { text, from: i, to: i, frames: 1 });
      else if (w.to !== i) Object.assign(w, { to: i, frames: w.frames + 1 });
    }
  });
  // One sighting is a misread letter or a passing sign; a caption stays up.
  return [...by.values()].filter((w) => w.frames > 1).sort((a, b) => b.frames - a.frames);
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

const WORDS = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** "Four-bedroom" → "4-bedroom", so that every number meets the facts check. */
export const digits = (s: string): string => s.replace(new RegExp(`\\b(${WORDS.join('|')})\\b`, 'gi'), (w) => String(WORDS.indexOf(w.toLowerCase()) + 2));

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
  // Photos 1 and 3 can be the same room from two sides: only the facts may say there is a second one.
  if (/\b(another|a second|a third|other|both) (living|sitting|dining|kitchen|bedroom|bathroom|room|lounge|salon)/i.test(all) && !/\b(another|second|2|two) (living|sitting|dining|kitchen|lounge|salon)/i.test(f.evidence)) out.push('a second room nobody stated: photos can show one room twice');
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
