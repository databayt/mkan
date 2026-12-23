import { describe, expect, it } from 'vitest';
import { byRoom, coverPhoto, hasHomePhotos, pagePhotos, roomOf } from '../../src/lib/home-photos';
import { cardImages } from '../../src/lib/listing-price';
import { aloneProblem, bothLooks, filedAs, brake, digits, dropReason, orderShots, parseLabels, parsePairs, pickShots, readable, textProblems, wordsOf, parseFrames, parseStills, pickFrames, type View } from '../../scripts/crm/tiktok-photos-pure';

const made = (room: string, n = 1) => `https://cdn.databayt.org/mkan/uploads/tiktok/7720000000000000001/photos/202612181500/${room}-${n}.webp`;
const raw = 'https://cdn.databayt.org/mkan/uploads/tiktok/7720000000000000001/3.jpg';
const view = (n: number, room: View['room'], score: number, keep = true): View => ({ n, t: n, room, score, keep, features: [] });

describe('home photos on the web', () => {
  it('reads the room from the name and never takes a raw still for a made photo', () => {
    expect(roomOf(made('kitchen', 2))).toBe('kitchen');
    expect(roomOf(raw)).toBeNull();
    expect(roomOf(made('garage'))).toBeNull();
    expect(hasHomePhotos([made('living'), raw])).toBe(false);
    expect(hasHomePhotos([])).toBe(false);
  });
  it('covers with the made photo, else the poster, else the first photo', () => {
    const video = { videoUrl: 'v.mp4', videoPosterUrl: 'p.jpg' };
    expect(coverPhoto({ photoUrls: [made('living')], ...video })).toBe(made('living'));
    expect(coverPhoto({ photoUrls: [raw], ...video })).toBe('p.jpg');
    expect(coverPhoto({ photoUrls: [raw] })).toBe(raw);
    expect(coverPhoto({ photoUrls: [] })).toBeNull();
  });
  it('shows the gallery on a card once the home has one', () => {
    const video = { videoUrl: 'v.mp4', videoPosterUrl: 'p.jpg' };
    expect(cardImages({ photoUrls: [made('living'), made('kitchen')], ...video })).toEqual([made('living'), made('kitchen')]);
    expect(cardImages({ photoUrls: [raw], ...video })).toEqual(['p.jpg']);
  });
  it('groups by room in the order shown', () => {
    expect(byRoom([made('living'), made('kitchen'), made('living', 2)]).map((g) => [g.room, g.urls.length])).toEqual([['living', 2], ['kitchen', 1]]);
  });
});

describe('the pictures a page shows', () => {
  it('never shows a video, nor the raw stills of one', () => {
    expect(pagePhotos({ photoUrls: [raw, raw], videoUrl: 'v.mp4', videoPosterUrl: 'p.jpg' })).toEqual(['p.jpg']);
    expect(pagePhotos({ photoUrls: [raw], videoUrl: 'v.mp4', videoPosterUrl: null })).toEqual([]);
    expect(pagePhotos({ photoUrls: [made('living')], videoUrl: 'v.mp4', videoPosterUrl: 'p.jpg' })).toEqual([made('living')]);
    expect(pagePhotos({ photoUrls: [raw] })).toEqual([raw]);
  });
});

describe('photos cut from the video', () => {
  const row = (n: number, over: object = {}) => ({ n, room: 'living', person: false, words: false, collage: false, keep: true, score: 8, same: null, ...over });
  const look = (rows: object[], taken = false) => parseFrames(JSON.stringify({ taken, views: rows }), rows.length)!;
  it('refuses an answer that does not cover every photo once', () => {
    expect(parseFrames(JSON.stringify({ views: [row(1)] }), 2)).toBeNull();
    expect(parseFrames(JSON.stringify({ views: [row(1), row(1)] }), 2)).toBeNull();
  });
  it('lets one look refuse a person or words, and takes silence for a yes', () => {
    const { picks, dropped } = pickFrames(look([row(1), row(2), row(3), row(4)]), look([row(1, { person: true }), row(2, { words: true }), row(3, { collage: undefined }), row(4)]));
    expect(picks.map((p) => p.n)).toEqual([4]);
    expect(dropped).toEqual({ person: 1, words: 1, collage: 1 });
  });
  it('refuses every photo when a mark runs through the whole video', () => {
    const rows = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => row(n, { words: n <= 4 }));
    expect(pickFrames(look(rows), look(rows))).toEqual({ picks: [], dropped: { words: 8 } });
    const few = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => row(n, { words: n <= 3 }));
    expect(pickFrames(look(few), look(few)).picks.length).toBeGreaterThan(0);
  });
  it('takes a still off for a person or a contact, and trusts no partial answer', () => {
    expect(parseStills('{"photos":[{"n":1,"person":true,"contact":false},{"n":2,"person":false,"contact":true},{"n":3,"person":false,"contact":false}]}', 3)).toEqual([true, true, false]);
    expect(parseStills('{"photos":[{"n":1,"person":true}]}', 2)).toBeNull();
  });
  it('keeps the better of two pictures of one view, and claims no room the looks disagree on', () => {
    const rows = [row(1, { score: 6 }), row(2, { score: 9, same: 1 }), row(3)];
    const { picks } = pickFrames(look(rows), look([rows[0]!, rows[1]!, row(3, { room: 'bedroom' })]));
    expect(picks.map((p) => [p.n, p.room])).toEqual([[2, 'living'], [3, 'detail']]);
  });
});

describe('choosing and ordering', () => {
  it('keeps only answers about frames it was shown, once each, with a known room', () => {
    const l = parseLabels('ok {"taken":false,"views":[{"n":1,"room":"living","keep":true,"score":8},{"n":1,"room":"kitchen","keep":true,"score":9},{"n":9,"room":"living","keep":true,"score":9},{"n":2,"room":"cave","keep":true,"score":9},{"n":3,"room":"bedroom","keep":true,"score":2}]}', [{ n: 1, t: 0.5 }, { n: 2, t: 1 }, { n: 3, t: 2 }]);
    expect(l.views.filter((v) => v.keep).map((v) => v.n)).toEqual([1]);
  });
  it('takes every room before a second picture of one', () => {
    const got = pickShots([view(1, 'bedroom', 9), view(2, 'bedroom', 8), view(3, 'kitchen', 5), view(4, 'living', 4), view(5, 'living', 9, false)], 3);
    expect(got.map((v) => v.n).sort()).toEqual([1, 3, 4]);
  });
  it('never shows more hallways than a listing would', () => {
    expect(pickShots([1, 2, 3].map((n) => view(n, 'hallway', 9)))).toHaveLength(1);
  });
  it('opens with a wide room and then follows Airbnb', () => {
    const s = (room: View['room'], score: number, wide: boolean, t: number) => ({ room, score, wide, t });
    const got = orderShots([s('bathroom', 10, true, 1), s('bedroom', 7, true, 2), s('living', 6, true, 3), s('kitchen', 7, false, 4), s('living', 7, false, 5)]);
    expect(got.map((x) => x.room)).toEqual(['living', 'living', 'kitchen', 'bedroom', 'bathroom']);
    expect(got[0]!.wide).toBe(true);
  });
});

describe('the last look', () => {
  it('passes only a clear yes', () => {
    expect(aloneProblem('{"worst":"soft corner","smeared":false,"room":true}')).toBeNull();
    expect(aloneProblem('{"smeared":true,"room":true}')).toBe('smeared');
    expect(aloneProblem('{"smeared":false,"room":false}')).toBe('no-room');
    expect(aloneProblem('{"room":true}')).toBe('smeared');
    expect(aloneProblem('sorry')).toBe('not checked');
  });
  it('files a photo under a room only when a look agrees', () => {
    const v = { n: 1, same: true, flaw: null, quality: 7 };
    expect(filedAs({ ...v, room: 'kitchen' }, 'living')).toBe('kitchen');
    expect(filedAs({ ...v, rooms: ['bedroom', 'hallway'] }, 'bedroom')).toBe('bedroom');
    expect(filedAs({ ...v, rooms: ['bathroom', 'hallway'] }, 'bedroom')).toBe('detail');
  });
  it('lets no text invent a second room', () => {
    const t = { title: 'Villa in Kicukiro', description: `${'A calm home with light. '.repeat(14)}Another living area has cream curtains.` };
    expect(textProblems(t, { numbers: [], evidence: 'living' }).join()).toContain('second room');
    expect(textProblems(t, { numbers: [], evidence: 'voice: there is a second living room' })).toEqual([]);
  });
});

describe('the checks fail closed', () => {
  const ok = { n: 1, same: true, flaw: null, quality: 7 };
  it('drops a photo nobody checked', () => {
    expect(parsePairs('{"photos":[{"n":1,"same":true,"quality":7,"room":"hallway"}]}', 1)[0]!.room).toBe('hallway');
    expect(parsePairs('{"photos":[{"n":1,"same":true,"quality":7,"room":"garage"}]}', 1)[0]!.room).toBeUndefined();
    const [a] = parsePairs('{"photos":[{"n":1,"same":true,"flaw":"none","quality":7}]}', 1);
    // One answer for two photos: counted some other way, so neither photo passes.
    const [c, b] = parsePairs('{"photos":[{"n":1,"same":true,"flaw":null,"quality":7}]}', 2);
    expect(dropReason({ text: [], distance: 3, verdict: c! })).toBe('not-the-footage');
    const look = (quality: number, flaw: string | null = null) => [{ n: 1, same: true, flaw, quality }];
    const why = (x: ReturnType<typeof look>, y: ReturnType<typeof look>) => dropReason({ text: [], distance: 0, verdict: bothLooks(x, y)[0]! });
    expect(why(look(5), look(6))).toBeNull();
    expect(why(look(5), look(5))).toBe('weak');
    expect(why(look(7), look(7, 'a broken beam'))).toBe('flaw');
    expect(dropReason({ text: [], distance: 3, verdict: a! })).toBeNull();
    expect(dropReason({ text: [], distance: 3, verdict: b! })).toBe('not-the-footage');
  });
  it('drops for text, change, a flaw or a weak picture', () => {
    expect(dropReason({ text: ['0780'], distance: 0, verdict: ok })).toBe('text-on-photo');
    expect(dropReason({ text: [], distance: 30, verdict: ok })).toBe('changed');
    expect(dropReason({ text: [], distance: 0, verdict: { ...ok, flaw: 'a seam' } })).toBe('flaw');
    expect(dropReason({ text: [], distance: 0, verdict: { ...ok, quality: 3 } })).toBe('weak');
    expect(dropReason({ text: [], distance: 0, verdict: { ...ok, quality: 5 } })).toBe('weak');
  });
  it('reads a faint number, and leaves noise alone', () => {
    const b = (text: string, conf: number) => ({ text, conf, w: 0.1, h: 0.02 });
    expect(readable([b('07800 000', 0.3), b('I.', 1), b('350K', 0.9), b('xyz', 0.2)])).toEqual(['07800 000', '350K']);
  });
  it('stops a run that keeps failing, not a run that just began', () => {
    const r = (ok: number, bad: number) => [...Array(ok).fill({ ok: true }), ...Array(bad).fill({ ok: false })];
    expect(brake(r(0, 5))).toBe(false);
    expect(brake(r(2, 4))).toBe(true);
    expect(brake(r(3, 3))).toBe(false);
  });
});

describe('what the text may say', () => {
  const facts = { numbers: [3, 2], evidence: 'area: Kanombe\nvoice: water tank of 5,000 litres' };
  const long = (s: string) => `${s} ${'The living room opens to a terrace through glass doors. '.repeat(6)}`;
  it('passes a plain, sourced text', () => {
    expect(textProblems({ title: '3-bedroom house in Kanombe', description: long('A 5,000 litre tank.') }, facts)).toEqual([]);
  });
  it('refuses a contact, an unsourced number, nightly words and a long title', () => {
    const p = (title: string, d: string) => textProblems({ title, description: long(d) }, facts);
    expect(digits('Four-bedroom home with two baths, often')).toBe('4-bedroom home with 2 baths, often');
    expect(p('Four-bedroom house', 'A house with a yard.').join()).toContain('number in words');
    expect(p('House', 'Call +250 780 000 000.')).toContain('contact');
    expect(p('House', 'A garden of 400 square metres.')).toContain('number-400');
    expect(p('House', 'Price is per night.')).toContain('nightly-words');
    expect(p('x'.repeat(51), '')).toContain('title-length');
  });
});

describe('the second engine', () => {
  const ok = { n: 1, same: true, flaw: null, quality: 5.8 };
  it('refuses walls that still lean and holds a higher bar, and changes nothing for the first engine', () => {
    expect(dropReason({ text: [], distance: 0, verdict: ok })).toBeNull();
    expect(dropReason({ text: [], distance: 0, verdict: ok, strict: true })).toBe('weak');
    expect(dropReason({ text: [], distance: 0, verdict: { ...ok, quality: 8 }, lean: 4, strict: true })).toBe('leaning');
    expect(dropReason({ text: [], distance: 0, verdict: { ...ok, quality: 8 }, lean: null, strict: true })).toBeNull();
  });
  it('keeps each written line once with the frames it was up, and drops a single misread', () => {
    const b = (text: string, conf = 0.9) => ({ text, conf });
    expect(wordsOf([[b('2 Rooms 500k'), b('x1z')], [b('2 rooms 500K')], [b('faint', 0.2)], [b('faint', 0.2)]])).toEqual([{ text: '2 Rooms 500k', from: 0, to: 1, frames: 2 }]);
  });
});
