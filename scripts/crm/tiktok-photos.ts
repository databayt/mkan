/**
 * pnpm tt:photos — a TikTok home's video → listing photos, a title and a description, into the CRM and the web
 * app (mkan#170, 2026-12-18). Run by the sweep (hermes/tiktok-sweep.sh) and from the Kun app's Image department.
 *
 *   pnpm tt:photos --id=K7510             dry: the photos and a board of them in .data/home-photos/<video>/
 *   pnpm tt:photos --id=K7510,K7511      the same for several
 *   pnpm tt:photos --limit=50 --apply     the next homes, the ones on the site first
 *   pnpm tt:photos --id=K7510 --apply --reviewed   save the very photos of the last dry run
 *   pnpm tt:photos --remove=K7510 --apply put the home back as it was
 *   pnpm tt:photos --status [--json]      what is live, what was refused and why, what Claude cost
 *   --text                                also write a new title and description (about ten times the cost)
 *
 * Three engines. The default (2026-12-23) cuts the best moments out of the video as they are (photo-frames.py): seconds
 * a home, no pixel invented. --engine=1 stitches several moments into a wider photo and sharpens it (home-photos.py):
 * minutes a home, for one that matters. --engine=2 is that with upright walls, dry only until Abdout has seen it.
 *
 * Nobody looks before a home goes live (Abdout, 2026-12-18), so each check fails closed, a home with fewer than 3 good
 * photos is left alone, and a run that keeps failing stops itself. Twenty is written before the listing:
 * crm:tiktok-mirror copies Twenty over it.
 */
import { config } from 'dotenv';
config({ override: true, quiet: true });
process.env.PRISMA_QUIET ??= '1';

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { hasHomePhotos, ROOMS, type Room } from '../../src/lib/home-photos';
import { dHashFromGrey, hamming } from '../../src/lib/pricing/risk-pure';
import { AnthropicCap, MONTHLY_CAP_USD, monthSpend, runAnthropic } from './anthropic-reader';
import { firstLine, ocrBin, ocrBoxes } from './tiktok-ocr';
import { photoEye, frameViews, type Frames } from './tiktok-frames';
import { fetchFailure } from './tiktok-post-pure';
import { rwandaPhonesInText } from './tiktok-pure';
import { ALONE_PROMPT, FRAME_PROMPT, PAIR_PROMPT, parseFrames, pickFrames, type FrameLook, type FramePick, aloneProblem, bothLooks, digits, filedAs, brake, dropReason, jsonIn, MIN_GOOD, orderShots, parseLabels, parsePairs, pickShots, readable, textProblems, wordsOf } from './tiktok-photos-pure';
import { postToMkan, recordRun } from './notify';
import { twentyClient } from './twenty-rest';

const argv = (n: string, d = ''): string => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? d;
const flag = (n: string): boolean => process.argv.includes(`--${n}`);
const APPLY = flag('apply');
/** The second engine keeps its own files and state, so the sweep's first engine never picks up its dry runs. */
const V2 = argv('engine') === '2';
/** The default engine: photos cut from the video as they are. */
const CUT = argv('engine', 'cut') === 'cut';
const DATA = join(__dirname, '.data', V2 ? 'home-photos-v2' : 'home-photos');
const SRC = join(__dirname, '.data', 'tiktok-post', 'src');
const LEDGER = join(__dirname, '.data', 'tiktok', 'videos.json');
const STATE = join(DATA, 'state.json');
const LOCK = join(__dirname, '.data', 'home-photos', '.lock');
const PY = join(__dirname, '.data', 'home-photos-venv', 'bin', 'python');
const REALESRGAN = (process.env.REALESRGAN ?? '').trim() || join(homedir(), '.local/opt/realesrgan/realesrgan-ncnn-vulkan');
/** A run stops starting new homes after this long; the next one carries on. */
const MAX_MIN = Number(argv('minutes', '50'));
/** Raise it to make every home again with a better engine. */
const ENGINE = CUT ? 'cut-v3' : V2 ? 'footage-v2' : 'footage-v1';
const LIGHTCRAFT = (process.env.LIGHTCRAFT_CLI ?? '').trim() || join(homedir(), '.local/share/lightcraft-cli/lightcraft-cli');

type Status = 'live' | 'dry' | 'thin' | 'taken' | 'no-video' | 'error' | 'removed';
interface Done { status: Status; engine: string; at: string; photos?: number; why?: string; title?: string; tries?: number }
type State = Record<string, Done>;
const readJson = <T>(p: string, d: T): T => (existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as T) : d);
const writeJson = (p: string, v: unknown): void => {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(`${p}.tmp`, JSON.stringify(v, null, 2));
  renameSync(`${p}.tmp`, p);
};
/** A Python error's own words are its last line, not "Traceback". */
const wordsOfError = (e: unknown): string => (/Traceback/.test(String((e as { stderr?: string }).stderr)) ? String((e as { stderr?: string }).stderr).trim().split('\n').pop()!.slice(0, 200) : firstLine(e));
/** One home needs about 1 GB while it is made, and other jobs on this Mac write too. */
const FREE_GB = CUT ? 1.5 : 6;
const freeGb = (): number => {
  const d = statfsSync(DATA);
  return (d.bavail * d.bsize) / 1024 ** 3;
};
const idOf = (ref: string): number => Number(ref.replace(/^K/i, ''));
const undoKey = (id: number): string => `home-photos:v1:${id}`;

async function database() {
  return (await import('../../src/lib/db')).db;
}
const SELECT = {
  id: true, sourceListingId: true, sourceUrl: true, title: true, description: true, photoUrls: true, isPublished: true, videoUrl: true, videoPosterUrl: true,
  bedrooms: true, bathrooms: true, propertyType: true, priceMonth: true, furnished: true, amenities: true, isParkingIncluded: true,
  depositMonths: true, waterIncluded: true, electricityIncluded: true,
  location: { select: { address: true, state: true, sector: true, neighbourhood: true } },
} as const;
async function loadHomes(where: Record<string, unknown>) {
  return (await database()).listing.findMany({ where: { source: 'TIKTOK', rentPeriod: 'MONTHLY', ...where }, select: SELECT, orderBy: { id: 'desc' } });
}
type Home = Awaited<ReturnType<typeof loadHomes>>[number];
/** One video can carry several homes (`tiktok:<id>#2`); which room belongs to which is not knowable, so those wait. */
const videoIdOf = (h: Home): string | null => /^tiktok:(\d{8,})$/.exec(h.sourceListingId ?? '')?.[1] ?? null;

/** The broker's video: kept by the intake, else fetched again. Null = gone, or a photo post with no picture track. */
function videoFile(h: Home, id: string): string | null {
  const file = join(SRC, `${id}.mp4`);
  if (!existsSync(file)) {
    if (!h.sourceUrl) return null;
    mkdirSync(SRC, { recursive: true });
    try {
      execFileSync('yt-dlp', ['-q', '--no-warnings', '-f', 'b[ext=mp4]/b', '-o', file, h.sourceUrl], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000 });
    } catch (e) {
      if (fetchFailure(String((e as { stderr?: string }).stderr ?? '')) === 'network') throw new Error('no network to fetch the video');
      return null;
    }
  }
  return existsSync(file) ? file : null;
}

function py<T>(...args: string[]): T {
  const out = execFileSync('nice', [PY, join(__dirname, 'home-photos.py'), ...args], { encoding: 'utf8', timeout: 900_000, maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  return JSON.parse(out.trim().split('\n').pop()!) as T;
}

interface Made { at: number; file?: string; frame?: string; shape?: 'wide' | 'tall'; refused?: string; from: number[]; seam: number; widened: number; filled?: number }

/** Frames in, one finished photo each. Nano Banana would take this function's place, never the checks after it. */
async function develop(dir: string, made: Made[]): Promise<(string | null)[]> {
  const inDir = join(dir, 'up-in');
  const upDir = join(dir, 'up-out');
  for (const f of readdirSync(dir)) if (/^((photo|pair)-\d+(-[ab])?\.jpg|ready\.json)$/.test(f)) rmSync(join(dir, f)); // a run before this one
  for (const d of [inDir, upDir]) {
    rmSync(d, { recursive: true, force: true });
    mkdirSync(d, { recursive: true });
  }
  // Four times 800 is already twice the photo's final size: anything larger costs minutes and shows nothing.
  for (const [i, m] of made.entries()) if (m.file) await sharp(m.file).resize(800, 800, { fit: 'inside', withoutEnlargement: true, kernel: 'lanczos3' }).png().toFile(join(inDir, `${i}.png`));
  execFileSync('nice', [REALESRGAN, '-i', inDir, '-o', upDir, '-n', 'realesrgan-x4plus', '-s', '4', '-f', 'png', '-m', join(dirname(REALESRGAN), 'models')], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 1_800_000 });
  const out: (string | null)[] = [];
  for (const [i, m] of made.entries()) {
    if (!m.file || !existsSync(join(upDir, `${i}.png`))) {
      out.push(null);
      continue;
    }
    const [w, h] = m.shape === 'wide' ? [1440, 1080] : [1080, 1440];
    // A third of the plain footage stays in: the model alone looks painted.
    const plain = await sharp(m.file).resize(w, h, { kernel: 'lanczos3' }).ensureAlpha(0.35).png().toBuffer();
    const file = join(dir, `photo-${String(i + 1).padStart(2, '0')}.jpg`);
    await sharp(join(upDir, `${i}.png`)).resize(w, h, { kernel: 'lanczos3' }).composite([{ input: plain }]).jpeg({ quality: 93 }).toFile(file);
    out.push(file);
  }
  return out;
}

/** Upright walls and a photographer's light, in place. How far the walls still lean, by photo; null = nothing upright in it. */
function polish(files: string[]): Map<string, number | null> {
  const out = execFileSync('nice', [PY, join(__dirname, 'photo-polish.py'), `--lc=${LIGHTCRAFT}`, ...files], { encoding: 'utf8', timeout: 600_000, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Map((JSON.parse(out) as { file: string; lean: number | null }[]).map((r) => [r.file, r.lean]));
}

const hashOf = async (file: string): Promise<string> => dHashFromGrey(await sharp(file).greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer());
const small = async (file: string, to: string, edge = 640): Promise<string> => {
  await sharp(file).resize(edge, edge, { fit: 'inside' }).jpeg({ quality: 82 }).toFile(to);
  return to;
};

/** The picture's number printed above it: the reader labels what it reads there and never has to count. */
async function numbered(file: string, n: number, to: string): Promise<string> {
  const pic = await sharp(file).resize(512, 512, { fit: 'inside' }).toBuffer({ resolveWithObject: true });
  const bar = Buffer.from(`<svg width="${pic.info.width}" height="40"><rect width="100%" height="100%" fill="#fff"/><text x="10" y="31" font-family="Helvetica" font-size="30" font-weight="bold">${n}</text></svg>`);
  await sharp({ create: { width: pic.info.width, height: pic.info.height + 40, channels: 3, background: '#ffffff' } })
    .composite([{ input: bar, left: 0, top: 0 }, { input: pic.data, left: 0, top: 40 }]).jpeg({ quality: 82 }).toFile(to);
  return to;
}

/** Every view labelled exactly once, or asked again: a set counted some other way would put labels on the wrong rooms. */
async function label(seen: { n: number; t: number; file: string }[]) {
  const thumbs = await Promise.all(seen.map((v) => numbered(v.file, v.n, v.file.replace('view-', 'thumb-'))));
  for (let attempt = 0; attempt < 2; attempt++) {
    const got = parseLabels(await runAnthropic({ prompt: LABEL_PROMPT(thumbs.length), images: thumbs, maxTokens: 6000 }), seen);
    if (got.taken || got.views.length === seen.length) return got;
  }
  throw new Error('the reader did not label every view');
}

const LABEL_PROMPT = (n: number) => `These ${n} pictures are moments from one broker's walkthrough video of a home for monthly rent in Kigali, in order. The number printed above each picture, 1 to ${n}, is its n: answer once for every one of them. Words, prices, numbers or logos printed over the picture will be removed later: ignore them when you judge.
For each picture answer: which room it shows, and whether a professional property photographer would choose this moment for the listing.
keep = true only when the picture clearly shows a space a tenant cares about: level enough, not smeared by movement, not mostly a door, bare wall, floor or ceiling, no person (also not in a mirror or window), no title card or collage, no other building. When two pictures show the same view, keep only the better one; the same room from another side is a different view.
A listing needs a full set: keep every picture that shows a room, the kitchen, a bathroom, the building or the yard well enough, usually 8 to 14 of them. Empty rooms are normal: judge the room, not the furniture.
score = 0 to 10: how good the view is for a listing (the whole room visible, light, depth).
features = only things plainly visible (for example "sliding glass doors", "fitted cupboards"). Never guess.
rooms: ${ROOMS.join(', ')}. outside = the building, yard, gate, parking, balcony; view = scenery seen from the home.
taken = true only if words on the pictures say the home is already rented or taken.
Answer with JSON only: {"taken": false, "views": [{"n": 1, "room": "living", "keep": true, "score": 7, "features": ["..."]}]}`;

/** Frame and photo in one picture: sent apart, the checker sometimes counted pictures and judged the wrong photo. */
async function sideBySide(frame: string, photo: string, to: string): Promise<string> {
  const H = 760;
  const [a, b] = await Promise.all([[frame, 430], [photo, 1014]].map(([f, w]) => sharp(f as string).resize(w as number, H, { fit: 'inside' }).toBuffer({ resolveWithObject: true })));
  await sharp({ create: { width: a!.info.width + 40 + b!.info.width, height: H, channels: 3, background: '#ffffff' } })
    .composite([{ input: a!.data, left: 0, top: 0 }, { input: b!.data, left: a!.info.width + 40, top: 0 }]).jpeg({ quality: 85 }).toFile(to);
  return to;
}

/** Two looks at one photo alone; either can refuse it. */
async function alone(file: string): Promise<string | null> {
  const pic = await small(file, file.replace('photo-', 'alone-'), 1100);
  const [a, b] = await Promise.all([0, 1].map(async () => aloneProblem(await runAnthropic({ prompt: ALONE_PROMPT, images: [pic], maxTokens: 1500 }))));
  rmSync(pic, { force: true });
  return a ?? b ?? null;
}

/** What is known about the home, for the writer and the checker. Contacts are masked before anything is sent. */
function factsOf(h: Home, seen: { room: Room; features: string[] }[], ledger: { caption?: string; ocr?: string[]; transcript?: string } | undefined): { evidence: string; numbers: number[] } {
  const place = [h.location?.neighbourhood, h.location?.sector, h.location?.state].filter(Boolean).join(', ');
  const rows: [string, unknown][] = [
    ['home type', h.propertyType], ['bedrooms', h.bedrooms], ['bathrooms', h.bathrooms], ['area', place || h.location?.address], ['furnished', h.furnished],
    ['amenities', h.amenities.join(', ')], ['parking', h.isParkingIncluded || null], ['deposit in months', h.depositMonths], ['water included', h.waterIncluded],
    ['electricity included', h.electricityIncluded], ['current title', h.title], ['current description', h.description], ['video caption', ledger?.caption],
    ['words on the video', ledger?.ocr?.join(' | ')], ['voice', ledger?.transcript], ['seen in the photos', seen.map((s) => `${s.room}: ${s.features.join(', ')}`).join('; ')],
  ];
  const evidence = rows.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => `${k}: ${maskForModel(String(v))}`).join('\n').slice(0, 6000);
  return { evidence, numbers: [h.bedrooms, h.bathrooms, h.depositMonths].filter((n): n is number => n != null) };
}
const maskForModel = (s: string): string => s.replace(/\+?\d[\d\s().-]{7,}\d/g, '').replace(/@[\w.]+/g, '').replace(/https?:\/\/\S+/g, '');

const WRITE_PROMPT = (evidence: string) => `Write the title and description of a home for MONTHLY rent in Kigali, the way the best-reviewed Airbnb homes write theirs. Use only the facts below. A thing not stated or seen there does not exist: do not guess, do not soften a guess into "ideal for" or "close to".
Two photos can show the same room, so photos never say how many rooms share a feature: write "a bedroom opens onto the balcony", never "two of them", and never "another living area" or "a second bathroom" because two photos look different. Counts come only from the bedrooms and bathrooms lines.
When the caption, the words on the video or the voice name a place, that is the place: use it, and leave out any other area, sector or district.

FACTS
${evidence}

title: at most 50 characters. Home type, one true strength, the area. No price, no emoji, no capitals for shouting.
description: 400 to 900 characters of plain, warm English, short sentences, three parts separated by a blank line:
1. One or two sentences: what it is, where, what stands out.
2. Starts with "The space" on its own line, then room by room, only what is known.
3. Starts with "Good to know" on its own line: furnished or not, parking, water, deposit: only those stated. Leave this part out when none is stated.
No phone numbers, names, brokers, commission, price, TikTok or video. This is a long-term rent: never nights, guests or check-in. Write every number as a digit.
Answer with JSON only: {"title": "...", "description": "..."}`;

const TRUTH_PROMPT = (evidence: string, t: { title: string; description: string }) => `FACTS
${evidence}

TEXT
${t.title}
${t.description}

Two photos can show the same room: a count of rooms that share a feature ("two bedrooms have…", "both", "all") is unsupported unless the caption or the voice says it.
List every claim in TEXT that FACTS do not state or plainly show (a room, feature, number, place, condition, distance or term). Judge strictly; tone words such as "bright" need light or windows in FACTS. Answer with JSON only: {"unsupported": ["..."]}`;

/** A title and description that pass every check, or the reasons they did not: the home then keeps its own text. */
async function write(facts: { evidence: string; numbers: number[] }): Promise<{ text: { title: string; description: string } | null; why: string[] }> {
  let why: string[] = [];
  let ask = WRITE_PROMPT(facts.evidence);
  for (let attempt = 0; attempt < 4; attempt++) {
    const raw = jsonIn<{ title?: string; description?: string }>(await runAnthropic({ prompt: ask, maxTokens: 3000 }));
    const text = { title: digits(String(raw.title ?? '').trim()), description: digits(String(raw.description ?? '').trim()) };
    why = textProblems(text, facts);
    if (!why.length) {
      const bad = jsonIn<{ unsupported?: unknown }>(await runAnthropic({ prompt: TRUTH_PROMPT(facts.evidence, text), maxTokens: 2000 })).unsupported;
      if (Array.isArray(bad) && !bad.length) return { text, why: [] };
      why = Array.isArray(bad) ? bad.map((b) => `unsupported: ${String(b).slice(0, 80)}`) : ['not checked'];
    }
    ask = `${WRITE_PROMPT(facts.evidence)}\n\nYour last text was refused for: ${why.join('; ')}. Write it again without those.`;
  }
  return { text: null, why };
}

interface Photo { file: string; room: Room; score: number; t: number; wide: boolean; from: number[]; features: string[] }
interface Result { status: 'ready' | 'thin' | 'taken' | 'no-video'; photos: Photo[]; dropped: Record<string, number>; text: { title: string; description: string } | null; textWhy: string[]; why?: string; cover?: string | null }

/**
 * A home with too few photos is shown by its video's cover, and a cover with a person or a broker's number on it may
 * not stay. The file that takes its place; null = nothing clean, so it comes off; undefined = the cover is fine.
 */
async function coverOf(h: Home, dir: string, best: string | null, ask: (files: string[]) => Promise<[FrameLook, FrameLook]>): Promise<string | null | undefined> {
  if (!h.videoUrl) return undefined;
  if (best) return best;
  if (!h.videoPosterUrl) return undefined;
  const res = await fetch(h.videoPosterUrl);
  if (!res.ok) throw new Error('the cover could not be read');
  const file = join(dir, 'cover.jpg');
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  const [seen] = JSON.parse(execFileSync(photoEye(), [file], { encoding: 'utf8', timeout: 60_000 })) as { faces: [number, number][]; people: [number, number][] }[];
  // Each is [how sure, share of the picture]. A figure this large is the picture's subject, whatever the reader says.
  if (seen?.faces.some(([c, area]) => c > 0.5 && area > 0.002) || seen?.people.some(([c, area]) => c > 0.5 && area > 0.03)) return null;
  const [a, b] = await ask([file]);
  const why = [a.views[0]!.why, b.views[0]!.why];
  // Both looks must see it: a wrong word here would take a home's only picture away.
  return why.every((w) => w === 'person' || w === 'words') ? null : undefined;
}

/** The new cover goes up, or the old one comes off and the gate hides the home. The old address is kept. */
async function saveCover(h: Home, id: string, file: string | null): Promise<void> {
  const db = await database();
  let url: string | null = null;
  if (file) {
    const s3 = await import('../../src/lib/s3');
    const ns = process.env.NEXT_PUBLIC_CDN_NAMESPACE?.trim() || 'mkan';
    url = await s3.putObject({ key: `${ns}/uploads/listing-video/${id}-${Date.now().toString(36)}.jpg`, body: await sharp(file).jpeg({ quality: 88 }).toBuffer(), contentType: 'image/jpeg', cacheControl: 'public, max-age=31536000, immutable' });
    if (!url) throw new Error('the cover did not upload');
  }
  const key = `home-cover:v1:${h.id}`;
  const value = { was: h.videoPosterUrl, at: new Date().toISOString() };
  await db.waState.upsert({ where: { key }, create: { key, value }, update: {} });
  await db.listing.update({ where: { id: h.id }, data: { videoPosterUrl: url }, select: { id: true } });
}

/** The best moments of the video as they are: cut, looked at twice, then stood upright and lit. */
async function cutPhotos(h: Home, id: string): Promise<Result> {
  const none = (status: Result['status'], why: string, dropped: Record<string, number> = {}): Result => ({ status, photos: [], dropped, text: null, textWhy: [], why });
  const dir = join(DATA, id);
  mkdirSync(dir, { recursive: true });
  rmSync(join(dir, 'ready.json'), { force: true }); // a dry run before this one
  const ask = async (files: string[]): Promise<[FrameLook, FrameLook]> => {
    const thumbs = await Promise.all(files.map((f, i) => numbered(f, i + 1, join(dir, `thumb-${i + 1}.jpg`))));
    const look = async (): Promise<FrameLook> => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const got = parseFrames(await runAnthropic({ prompt: FRAME_PROMPT(files.length), images: thumbs, maxTokens: 6000 }), files.length);
        if (got) return got;
      }
      throw new Error('the reader did not answer for every photo');
    };
    return Promise.all([look(), look()]);
  };
  // The broker's own video first: the page's copy had its captions wiped frame by frame, which left smudges.
  let seen: Frames = { views: [] };
  let picks: FramePick[] = [];
  let dropped: Record<string, number> = {};
  let why = 'the video is gone';
  let moving = false;
  for (const from of h.videoUrl ? ['broker', 'page'] : ['broker']) {
    const video = from === 'page' ? h.videoUrl : videoFile(h, id);
    if (!video) continue;
    const now = frameViews(video, join(dir, from));
    if (now.error) {
      why = 'a photo post: no moving picture';
      continue;
    }
    moving = true;
    if (!now.views.length) {
      why = `no clean view in the video (${now.people ?? 0} frames with people, ${now.words ?? 0} with words, of ${now.frames})`;
      continue;
    }
    const [a, b] = await ask(now.views.map((v) => v.file));
    if (a.taken && b.taken) return none('taken', 'the video says it is taken');
    const got = pickFrames(a, b);
    if (!picks.length || got.picks.length > picks.length) {
      [seen, picks, dropped] = [now, got.picks, got.dropped];
      why = `${picks.length} of ${now.views.length} photos passed the checks`;
    }
    if (picks.length >= MIN_GOOD) break;
  }
  if (picks.length < MIN_GOOD) {
    const best = picks.length ? seen.views[picks[0]!.n - 1]!.file : null;
    return { ...none(moving ? 'thin' : 'no-video', why, dropped), cover: await coverOf(h, dir, best, ask) };
  }
  polish(picks.map((p) => seen.views[p.n - 1]!.file));
  const photos = orderShots(picks.map((p): Photo => {
    const v = seen.views[p.n - 1]!;
    return { file: v.file, room: p.room, score: p.score, t: v.t, wide: v.wide, from: [v.t], features: [] };
  }));
  const ledger = readJson<Record<string, { caption?: string; ocr?: string[]; transcript?: string }>>(LEDGER, {})[id];
  const written = flag('text') ? await write(factsOf(h, photos.map((p) => ({ room: p.room, features: p.features })), ledger)) : { text: null, why: ['not asked for'] };
  const ready: Result = { status: 'ready', photos, dropped, text: written.text, textWhy: written.why };
  writeJson(join(dir, 'ready.json'), { engine: ENGINE, result: ready });
  return ready;
}

async function make(h: Home, id: string): Promise<Result> {
  if (CUT) return cutPhotos(h, id);
  const none = (status: Result['status'], why: string, dropped: Record<string, number> = {}): Result => ({ status, photos: [], dropped, text: null, textWhy: [], why });
  const video = videoFile(h, id);
  if (!video) return none('no-video', 'the video is gone');
  const dir = join(DATA, id);
  mkdirSync(dir, { recursive: true });
  const ocr = `--ocr=${ocrBin()}`;
  const seen = py<{ error?: string; views: { n: number; t: number; file: string }[]; seconds: number }>('views', video, dir, ocr);
  if (seen.error) return none('no-video', 'a photo post: no moving picture');
  if (V2) {
    // What the video says in writing, kept as data: the broker's number, the price and the captions. Never on a photo.
    const words = wordsOf(readJson<{ text?: string; conf: number }[][]>(join(dir, 'boxes.json'), []));
    writeJson(join(dir, 'words.json'), { phones: rwandaPhonesInText(words.map((w) => w.text).join('\n')), captions: words });
  }
  const labels = await label(seen.views);
  if (labels.taken) return none('taken', 'the video says it is taken');
  const shots = pickShots(labels.views);
  if (shots.length < MIN_GOOD) return none('thin', `only ${shots.length} usable views in the video`);

  const { photos: made } = py<{ photos: Made[] }>('compose', video, dir, ocr, `--at=${shots.map((s) => s.t).join(',')}`);
  const dropped: Record<string, number> = {};
  const drop = (why: string) => void (dropped[why] = (dropped[why] ?? 0) + 1);
  made.forEach((m) => m.refused && drop(m.refused));
  if (made.filter((m) => m.file).length < MIN_GOOD) return none('thin', 'the words on the video cover too much', dropped);
  const files = await develop(dir, made);
  // Taken before the straightening: that moves every line a little, which is not the sharpener inventing something.
  const sharpened = await Promise.all(files.map((f) => (f ? hashOf(f) : null)));
  const polished = V2 ? polish(files.filter((f): f is string => !!f)) : new Map<string, number | null>();

  const alive = files.flatMap((f, i) => (f ? [{ f, i }] : []));
  const boxes = ocrBoxes(alive.map((a) => a.f));
  const pairs: string[] = [];
  for (const a of alive) {
pairs.push(await sideBySide(made[a.i]!.frame!, a.f, join(dir, `pair-${a.i}.jpg`)));
  }
  const look = async () => parsePairs(await runAnthropic({ prompt: PAIR_PROMPT(alive.length), images: pairs, maxTokens: 6000 }), alive.length);
  const verdicts = bothLooks(await look(), await look());
  const good: Photo[] = [];
  const judged: { n: number; distance: number; lean: number | null; why: string | null }[] = [];
  for (const [k, a] of alive.entries()) {
    const shot = shots[a.i]!;
    const distance = hamming(await hashOf(made[a.i]!.file!), sharpened[a.i]!);
    const room = filedAs(verdicts[k]!, shot.room);
    const why = dropReason({ text: readable(boxes[k]!), distance, verdict: verdicts[k]!, ...(V2 ? { lean: polished.get(a.f) ?? null, strict: true } : {}) }) ?? (await alone(a.f));
    judged.push({ n: a.i + 1, distance, lean: polished.get(a.f) ?? null, why });
    if (why) drop(why);
    else good.push({ file: a.f, room, score: verdicts[k]!.quality, t: shot.t, wide: made[a.i]!.shape === 'wide', from: made[a.i]!.from, features: room === shot.room ? shot.features : [] });
  }
  writeJson(join(dir, 'checks.json'), { shots, made, verdicts, judged, dropped });
  if (good.length < MIN_GOOD) return none('thin', `${good.length} of ${alive.length} photos passed the checks`, dropped);
  const photos = orderShots(good);
  const ledger = readJson<Record<string, { caption?: string; ocr?: string[]; transcript?: string }>>(LEDGER, {})[id];
  const { text, why } = await write(factsOf(h, photos.map((p) => ({ room: p.room, features: p.features })), ledger));
  const ready: Result = { status: 'ready', photos, dropped, text, textWhy: why };
  writeJson(join(dir, 'ready.json'), { engine: ENGINE, result: ready });
  return ready;
}

/** Before and after side by side, for a person to look at. */
async function board(id: string, photos: Photo[]): Promise<string> {
  const cell = 420;
  const tiles = await Promise.all(photos.map((p) => sharp(p.file).resize(cell, cell, { fit: 'contain', background: '#ffffff' }).jpeg().toBuffer()));
  const cols = Math.min(4, tiles.length);
  const file = join(DATA, id, 'board.jpg');
  await sharp({ create: { width: cols * cell, height: Math.ceil(tiles.length / cols) * cell, channels: 3, background: '#ffffff' } })
    .composite(tiles.map((input, i) => ({ input, left: (i % cols) * cell, top: Math.floor(i / cols) * cell }))).jpeg({ quality: 86 }).toFile(file);
  return file;
}

const links = (urls: string[]) => ({ primaryLinkUrl: urls[0] ?? '', primaryLinkLabel: '', secondaryLinks: urls.slice(1).map((url) => ({ url, label: '' })) });
type CrmHome = Record<string, unknown> & { id: string };
async function crmHome(h: Home): Promise<CrmHome> {
  const res = await twentyClient().rest<{ data?: { homes?: CrmHome[] } }>('GET', `homes?limit=2&depth=0&filter=${encodeURIComponent(`sourceId[eq]:"${h.sourceListingId}"`)}`);
  const rows = res.data?.homes ?? [];
  if (rows.length !== 1) throw new Error(`${rows.length} CRM homes for ${h.sourceListingId}`);
  return rows[0]!;
}

interface Undo { videoId: string; engine: string; at: string; made: { url: string; t: number; from: number[] }[]; crmId: string; crm: Record<string, unknown>; listing: { title: string | null; description: string | null; photoUrls: string[] } }
const CRM_FIELDS = ['titleEn', 'descriptionEn', 'photoUrls', 'coverPhotoUrl', 'photoCount', 'photoStage'] as const;

async function save(h: Home, id: string, r: Result): Promise<string[]> {
  const s3 = await import('../../src/lib/s3');
  if (!s3.isS3Configured()) throw new Error('S3 is not configured (AWS_* in .env)');
  const db = await database();
  const crm = await crmHome(h);
  const ns = process.env.NEXT_PUBLIC_CDN_NAMESPACE?.trim() || 'mkan';
  const stamp = new Date().toISOString().slice(0, 16).replace(/\D/g, '');
  const count = new Map<Room, number>();
  const urls: string[] = [];
  for (const p of r.photos) {
    const n = (count.get(p.room) ?? 0) + 1;
    count.set(p.room, n);
    const url = await s3.putObject({
      key: `${ns}/uploads/tiktok/${id}/photos/${stamp}/${p.room}-${n}.webp`,
      body: await sharp(p.file).webp({ quality: 84 }).toBuffer(),
      contentType: 'image/webp',
      cacheControl: 'public, max-age=31536000, immutable',
    });
    if (!url) throw new Error('a photo did not upload');
    urls.push(url);
  }
  // The way back, kept in the private database: old descriptions can carry a broker's number, so never on the CDN.
  // A second make keeps the first record: it holds the home as it was before any of this.
  const key = undoKey(h.id);
  const before = (await db.waState.findUnique({ where: { key } }))?.value as unknown as Undo | undefined;
  const undo: Undo = {
    videoId: id, engine: ENGINE, at: new Date().toISOString(), made: r.photos.map((p, i) => ({ url: urls[i]!, t: p.t, from: p.from })), crmId: crm.id,
    crm: before?.crm ?? Object.fromEntries(CRM_FIELDS.map((f) => [f, crm[f] ?? null])),
    listing: before?.listing ?? { title: h.title, description: h.description, photoUrls: h.photoUrls },
  };
  await db.waState.upsert({ where: { key }, create: { key, value: undo as never }, update: { value: undo as never } });
  await twentyClient().rest('PATCH', `homes/${crm.id}`, {
    photoUrls: links(urls), coverPhotoUrl: links(urls.slice(0, 1)), photoCount: urls.length, photoStage: 'MASTERED',
    ...(r.text ? { titleEn: r.text.title, descriptionEn: r.text.description } : {}),
  });
  await db.listing.update({ where: { id: h.id }, data: { photoUrls: urls, ...(r.text ? { title: r.text.title, description: r.text.description } : {}) }, select: { id: true } });
  return urls;
}

async function remove(ref: string): Promise<void> {
  const id = idOf(ref);
  const db = await database();
  const undo = (await db.waState.findUnique({ where: { key: undoKey(id) } }))?.value as unknown as Undo | undefined;
  if (!undo) throw new Error(`K${id} has no photos made from its video`);
  console.log(`K${id}: back to ${undo.listing.photoUrls.length} old photo(s) and its old text${APPLY ? '' : ' (dry run: pass --apply)'}`);
  if (!APPLY) return;
  const empty = links([]);
  await twentyClient().rest('PATCH', `homes/${undo.crmId}`, { ...undo.crm, photoUrls: undo.crm.photoUrls ?? empty, coverPhotoUrl: undo.crm.coverPhotoUrl ?? empty });
  await db.listing.update({ where: { id }, data: undo.listing as never, select: { id: true } });
  await db.waState.delete({ where: { key: undoKey(id) } });
  const state = readJson<State>(STATE, {});
  state[id] = { status: 'removed', engine: ENGINE, at: new Date().toISOString() };
  writeJson(STATE, state);
}

async function status(): Promise<void> {
  const state = readJson<State>(STATE, {});
  const homes = await loadHomes({ lostAt: null });
  const live = homes.filter((h) => hasHomePhotos(h.photoUrls));
  const byId = new Map(homes.map((h) => [String(h.id), h]));
  const boardOf = (id: string): string | null => {
    const file = join(DATA, videoIdOf(byId.get(id) ?? ({} as Home)) ?? '-', 'board.jpg');
    return existsSync(file) ? file : null;
  };
  const by: Record<string, number> = {};
  for (const d of Object.values(state)) by[d.status] = (by[d.status] ?? 0) + 1;
  const s = monthSpend();
  const out = {
    running: running() !== null,
    homes: homes.length, live: live.length, public: live.filter((h) => h.isPublished).length, waiting: homes.filter((h) => waits(h, state)).length, outcomes: by,
    last: Object.entries(state).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, Number(argv('last', '10'))).map(([id, d]) => ({ ref: `K${id}`, ...d, urls: hasHomePhotos(byId.get(id)?.photoUrls) ? byId.get(id)!.photoUrls : [], board: boardOf(id), page: `https://www.mkan.rw/en/k/K${id}` })),
    claude: { spent: s.usd, cap: MONTHLY_CAP_USD, month: s.month },
  };
  if (flag('json')) return console.log(JSON.stringify(out));
  console.log(`${out.live} of ${out.homes} homes have made photos (${out.public} public) · ${out.waiting} waiting`);
  console.log(`outcomes: ${Object.entries(by).map(([k, n]) => `${k} ${n}`).join(', ') || 'none yet'}`);
  for (const l of out.last) console.log(`  ${l.ref} ${l.status}${l.photos ? ` ${l.photos} photos` : ''}${l.why ? ` (${l.why})` : ''}`);
  console.log(`Claude: $${s.usd.toFixed(2)} of $${MONTHLY_CAP_USD} in ${s.month}`);
}

/** A home waits until it was made, or refused for something a rerun cannot change. An error gets three tries. */
function waits(h: Home, state: State): boolean {
  if (!videoIdOf(h) || hasHomePhotos(h.photoUrls)) return false;
  const d = state[h.id];
  return !d || d.engine !== ENGINE || d.status === 'dry' || (d.status === 'error' && (d.tries ?? 1) < 3);
}

/** The process making photos now, or null. */
function running(): number | null {
  const pid = Number(existsSync(LOCK) ? readFileSync(LOCK, 'utf8') : 0);
  if (!pid) return null;
  try {
    process.kill(pid, 0);
    return pid;
  } catch {
    return null; // that run is gone
  }
}

/** One run at a time, whoever starts it: the sweep or the Kun app. A dead run's lock is taken over. */
function lock(): boolean {
  mkdirSync(DATA, { recursive: true });
  mkdirSync(dirname(LOCK), { recursive: true });
  if (running() !== null) return false;
  writeFileSync(LOCK, String(process.pid));
  process.on('exit', () => rmSync(LOCK, { force: true }));
  return true;
}

/** `--id=K… --apply --reviewed`: save the very photos and text of the last dry run, not a new set nobody looked at. */
function reviewed(id: string): Result {
  const last = readJson<{ engine?: string; result?: Result }>(join(DATA, id, 'ready.json'), {});
  if (last.engine !== ENGINE || !last.result?.photos.every((p) => existsSync(p.file))) throw new Error('no dry run to save: run it without --apply first');
  return last.result;
}

async function run(): Promise<void> {
  if (!existsSync(PY)) throw new Error('the photo tools are missing: bash scripts/crm/install-home-photos.sh');
  if (V2 && APPLY) throw new Error('the second engine is dry only until Abdout has seen its photos (mkan#170)');
  if ((V2 || CUT) && !existsSync(LIGHTCRAFT)) throw new Error('LightCraft is missing: bash scripts/crm/install-home-photos.sh');
  if (!lock()) return console.log('another run is making photos now');
  const state = readJson<State>(STATE, {});
  const one = argv('id');
  const homes = one ? await loadHomes({ id: { in: one.split(',').map(idOf) } }) : (await loadHomes({ lostAt: null })).filter((h) => waits(h, state));
  if (one && !homes.length) throw new Error(`${one} is not a TikTok home`);
  // Hidden homes first: photos are what keeps most of them off the site. Then those whose video is already here.
  const here = (h: Home) => ((CUT && h.videoUrl) || existsSync(join(SRC, `${videoIdOf(h)}.mp4`)) ? 0 : 1);
  const seenNow = (h: Home) => (CUT && h.isPublished ? 0 : 1); // seconds a home: the ones people look at first
  homes.sort((a, b) => seenNow(a) - seenNow(b) || here(a) - here(b) || Number(a.isPublished) - Number(b.isPublished) || Number(!!a.videoUrl) - Number(!!b.videoUrl) || b.id - a.id);
  const started = Date.now();
  const tally: { ok: boolean }[] = [];
  const live: string[] = [];
  let covers = 0;
  let stopped = '';
  const limit = Number(argv('limit', one ? String(homes.length) : '5'));
  let worked = 0; // photo posts and lost videos cost no time, so they do not use up the run
  for (const h of homes) {
    if (worked >= limit) break;
    if ((Date.now() - started) / 60_000 > MAX_MIN) {
      stopped = `time is up (${MAX_MIN} min)`;
      break;
    }
    if (freeGb() < FREE_GB) {
      stopped = `the disk has under ${FREE_GB} GB free`;
      break;
    }
    const ref = `K${h.id}`;
    const id = videoIdOf(h);
    if (!id) {
      console.log(`${ref}: several homes in one video: skipped`);
      continue;
    }
    const t0 = Date.now();
    const note = (d: Omit<Done, 'engine' | 'at'>) => {
      state[h.id] = { ...d, engine: ENGINE, at: new Date().toISOString() };
      writeJson(STATE, state);
    };
    try {
      const r = (flag('reviewed') && reviewed(id)) || (await make(h, id));
      if (r.status !== 'no-video') worked++;
      const secs = Math.round((Date.now() - t0) / 1000);
      const lost = Object.entries(r.dropped).map(([k, n]) => `${k} ${n}`).join(', ');
      if (r.status !== 'ready') {
        note({ status: r.status, why: r.why });
        const cover = r.cover === undefined ? '' : r.cover ? ' · new cover' : ' · cover taken off';
        if (APPLY && r.cover !== undefined) {
          await saveCover(h, id, r.cover);
          covers++;
        }
        // A video with too few clean views is an answer, not a fault, when nothing is composed from it.
        if (!CUT && Object.keys(r.dropped).length) tally.push({ ok: false });
        console.log(`${ref}: ${r.status}: ${r.why}${lost ? ` [${lost}]` : ''}${cover} · ${secs}s`);
      } else {
        const pic = await board(id, r.photos);
        if (APPLY) {
          await save(h, id, r);
          live.push(ref);
        }
        note({ status: APPLY ? 'live' : 'dry', photos: r.photos.length, title: r.text?.title, ...(r.text ? {} : { why: 'old text kept' }) });
        tally.push({ ok: true });
        console.log(`${ref}: ${r.photos.length} photos${lost ? ` [dropped: ${lost}]` : ''} · ${r.text ? `"${r.text.title}"` : `old text kept (${r.textWhy.join('; ')})`} · ${secs}s\n  ${pic}`);
        if (!APPLY && r.text) console.log(r.text.description.replace(/^/gm, '    '));
      }
    } catch (e) {
      if (e instanceof AnthropicCap) {
        stopped = e.message;
        break;
      }
      worked++;
      tally.push({ ok: false });
      note({ status: 'error', why: wordsOfError(e), tries: (state[h.id]?.tries ?? 0) + 1 });
      console.error(`${ref}: error: ${wordsOfError(e)}`);
    }
    if (brake(tally)) {
      stopped = 'more than half of the homes failed';
      break;
    }
  }
  const failed = tally.filter((t) => !t.ok).length;
  const line = `${tally.length - failed} made, ${failed} failed${stopped ? ` · stopped: ${stopped}` : ''}`;
  console.log(line);
  if (!APPLY) return;
  if (live.length || covers) {
    const { runGate } = await import('./listings-gate-run');
    await runGate({ apply: true, source: 'TIKTOK', quiet: true });
  }
  await recordRun('tiktok-photos', !stopped.startsWith('more than half'), line);
  if (live.length || stopped) await postToMkan(`🏠 Home photos: ${line}${live.length ? `\n${live.slice(0, 8).map((r) => `https://www.mkan.rw/en/k/${r}`).join('\n')}` : ''}`);
}

(flag('status') ? status() : argv('remove') ? remove(argv('remove')) : run())
  .then(async () => (await database()).$disconnect())
  .catch((e) => {
    console.error(`❌ ${firstLine(e)}`);
    process.exit(1);
  });
