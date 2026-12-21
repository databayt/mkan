/**
 * Card v4 preview stills — nothing is uploaded, posted, fetched or written to a database. Works from the finished reels in
 * scripts/crm/.data/tiktok-post/<date>/<ref>.mp4 (and each day's queue.json for the row, <ref>.meta.json for the posted No.).
 * A finished reel already carries the v3 card from 0.6 s, so its picture is read at 0.5 s; a day that kept `<ref>.clean.mp4`
 * is read at ~4 s instead. The card goes on through the real graph (graphV4, as the reel render uses it).
 *
 *   pnpm tsx scripts/crm/tiktok-v4-preview.ts --out=<dir> [--wa="+250 780 984 777"]
 *
 * Writes v4-bright, v4-dark, v4-long, v4-short and v3-vs-v4 PNGs into <dir>.
 *
 * With --card=v5 it previews card v5 instead (tiktok-v5-card.ts, the same graph the reel render uses): per home a v5-<label>-<ref>-title.png
 * (at 1.5 s of an 8 s clip) and -facts.png (at 6 s), then, with --mp4, one v5-full-<ref>.mp4 of 8 s through the real graph.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

import type { PostRow } from './tiktok-post-pure';
import { CARD_V3, cardLinesV3, cardTintV3, glassGraph, luminance, quantile } from './tiktok-v2-pure';
import { cardStillsV3 } from './tiktok-v3-card';
import { cardStillsV4 } from './tiktok-v4-card';
import { cardLinesV4, graphV4 } from './tiktok-v4-pure';
import { cardStillsV5 } from './tiktok-v5-card';
import { graphV5, timingV5 } from './tiktok-v5-pure';
import { cardStillV6 } from './tiktok-v6-card';
import { graphV6 } from './tiktok-v6-pure';

const argv = (n: string, d = ''): string => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? d;
const DATA = join(__dirname, '.data', 'tiktok-post');
const OUT = argv('out');
if (!OUT) throw new Error('usage: tiktok-v4-preview.ts --out=<dir>');
/** v5 and v6 read only clean reels: a finished one already carries a card. */
const flat = ['v5', 'v6'].includes(argv('card'));
const ffmpeg = (args: string[]): void => void execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });

interface Frame {
  ref: string;
  /** The clip it was read from (a clean reel). */
  src: string;
  row: PostRow;
  short?: string;
  file: string;
  at: number;
  p10: number;
  p50: number;
}

/** Luminance quantiles of the patch of `file` that a card at (x, y, w, h) covers. */
async function patch(file: string, x: number, y: number, w: number, h: number): Promise<{ p10: number; p50: number }> {
  const { data, info } = await sharp(file).extract({ left: x, top: y, width: w, height: h }).resize(Math.round(w / 4), Math.round(h / 4)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const lums: number[] = [];
  for (let i = 0; i < data.length; i += info.channels) lums.push(luminance(data[i]!, data[i + 1]!, data[i + 2]!));
  lums.sort((a, b) => a - b);
  return { p10: quantile(lums, 0.1), p50: quantile(lums, 0.5) };
}

/** One frame, scaled and padded onto the 1080×1920 canvas (the reels already are that size). */
function grab(mp4: string, at: number, file: string): boolean {
  try {
    ffmpeg(['-ss', String(at), '-i', mp4, '-frames:v', '1', '-vf', 'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2', file]);
  } catch {
    return false;
  }
  return existsSync(file);
}

/** The day's rows: its queue.json, or (the preview folder keeps none) rows read back from each clean reel's caption: "2-bedroom apartment, Nyamirambo, RWF 500,000 a month". */
function dayRows(day: string): PostRow[] {
  const qf = join(DATA, day, 'queue.json');
  if (existsSync(qf)) return JSON.parse(readFileSync(qf, 'utf8')) as PostRow[];
  const rows: PostRow[] = [];
  for (const f of readdirSync(join(DATA, day)).filter((n) => n.endsWith('.clean.mp4'))) {
    const ref = f.replace('.clean.mp4', '');
    const txt = join(DATA, day, `${ref}.txt`);
    const m = existsSync(txt) ? /^(?:(\d+)-bedroom )?(\w+), (.+?), RWF ([\d,]+) a month/.exec(readFileSync(txt, 'utf8')) : null;
    if (!m) continue;
    const type = ({ apartment: 'Apartment', room: 'Rooms', studio: 'Tinyhouse', villa: 'Villa' } as Record<string, string>)[m[2]!] ?? 'House';
    rows.push({ id: Number(ref.slice(1)), code: ref, source: 'TIKTOK', priceMonth: Number(m[4]!.replace(/,/g, '')), bedrooms: m[1] ? Number(m[1]) : null, bathrooms: null, propertyType: type, photoUrls: [], area: m[3]!, district: null } as unknown as PostRow);
  }
  return rows;
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const work = join(OUT, '.work');
  mkdirSync(work, { recursive: true });
  const wa = argv('wa', '+250 780 984 777');
  const frames: Frame[] = [];
  const seen = new Set<string>();
  for (const day of [...readdirSync(DATA).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse(), ...(flat ? ['preview'] : [])]) {
    for (const row of dayRows(day)) {
      const ref = row.code?.trim() || `K${row.id}`;
      const clean = join(DATA, day, `${ref}.clean.mp4`);
      const reel = join(DATA, day, `${ref}.mp4`);
      // v5 previews read only clean reels: a finished reel carries the v3 card, which would show through.
      const src = existsSync(clean) ? clean : existsSync(reel) && !flat ? reel : null;
      if (!src || seen.has(ref)) continue;
      seen.add(ref);
      const metaFile = join(DATA, day, `${ref}.meta.json`);
      const short = existsSync(metaFile) ? (JSON.parse(readFileSync(metaFile, 'utf8')) as { card?: { short?: number } }).card?.short : undefined;
      for (const at of src === clean ? [4, 8, 12] : [0.5]) {
        const file = join(work, `${ref}-${at}.png`);
        if (!grab(src, at, file)) continue;
        // The patch the v4 box covers (its height is not known before the text is laid out: the 1040..1420 band is its range).
        const p = await patch(file, 64, 1040, 864, 380);
        frames.push({ ref, src, row, short: short != null ? `No. ${short}` : undefined, file, at, ...p });
      }
    }
  }
  if (!frames.length) throw new Error('no finished reels found under scripts/crm/.data/tiktok-post');
  // One frame per home: the one nearest 4 s.
  const byRef = new Map<string, Frame>();
  for (const f of frames) if (!byRef.has(f.ref) || Math.abs(f.at - 4) < Math.abs(byRef.get(f.ref)!.at - 4)) byRef.set(f.ref, f);
  const homes = [...byRef.values()];
  const titleLen = (f: Frame): number => cardLinesV4(f.row, wa).title.length;

  const used = new Set<string>();
  const pick = (by: (f: Frame) => number): Frame => {
    const f = homes.filter((x) => !used.has(x.ref)).sort((a, b) => by(b) - by(a))[0] ?? homes.sort((a, b) => by(b) - by(a))[0]!;
    used.add(f.ref);
    return f;
  };
  // The real homes' titles all wrap to two lines at full size, so the long and short cases borrow a real frame and row and
  // swap the place (preview only): a three-line-wanting name, and a one-line room.
  const withRow = (f: Frame, over: Partial<PostRow>): Frame => ({ ...f, row: { ...f.row, ...over } });
  const chosen: { label: string; f: Frame }[] = [
    { label: 'bright', f: pick((f) => f.p50) },
    { label: 'dark', f: pick((f) => -f.p50) },
    { label: 'long', f: withRow(pick(titleLen), { area: 'Kimihurura Kigali Heights Extension Gasabo', district: null }) },
    { label: 'short', f: withRow(pick((f) => -titleLen(f)), { propertyType: 'Rooms', bedrooms: 1, area: 'Remera', district: null }) },
  ];

  if (argv('card') === 'v6') {
    await Promise.all(chosen.flatMap(({ label, f }) => [false, true].map(async (split) => {
      const dir = join(work, `v6-${label}-${split ? 3 : 2}`);
      mkdirSync(dir, { recursive: true });
      const s6 = await cardStillV6(dir, f.row, split);
      const out = join(OUT, `v6-${label}-${f.ref}-${split ? 3 : 2}lines.png`);
      ffmpeg(['-loop', '1', '-framerate', '30', '-t', '2', '-i', f.file, '-loop', '1', '-framerate', '30', '-t', '2', '-i', s6.card, '-filter_complex', graphV6(s6.geom), '-map', '[v]', '-ss', '1.5', '-frames:v', '1', out]);
      console.log(`${label} ${f.ref} "${s6.lines.title.join(' / ')}" "${s6.lines.facts}" ${JSON.stringify(s6.sizes)} x ${s6.geom.x}..${s6.geom.x + s6.geom.w} y ${s6.geom.y}..${s6.geom.y + s6.geom.h}`);
    })));
    return;
  }

  if (argv('card') === 'v5') {
    const t5 = timingV5(8);
    for (const { label, f } of chosen) {
      const dir = join(work, `v5-${label}-${f.ref}`);
      mkdirSync(dir, { recursive: true });
      const s5 = await cardStillsV5(dir, f.row);
      const loop = (i: string): string[] => ['-loop', '1', '-framerate', '30', '-t', '7', '-i', i];
      for (const [phase, at] of [['title', 1.5], ['facts', 6]] as const) {
        const out = join(OUT, `v5-${label}-${f.ref}-${phase}.png`);
        ffmpeg([...loop(f.file), ...loop(s5.box), ...loop(s5.title), ...loop(s5.facts), '-filter_complex', graphV5(s5.geom, t5), '-map', '[v]', '-ss', String(at), '-frames:v', '1', out]);
      }
      console.log(`${label.padEnd(6)} ${f.ref} @${f.at}s p50 ${f.p50.toFixed(3)} size ${s5.size} "${s5.lines.title.join(' / ')}" · "${s5.lines.facts.top} / ${s5.lines.facts.rent}" box y ${s5.geom.y}..${s5.geom.y + s5.geom.h} h ${s5.geom.h}`);
    }
    if (process.argv.includes('--mp4')) {
      const f = chosen[0]!.f;
      const s5 = await cardStillsV5(join(work, `v5-bright-${f.ref}`), f.row);
      const out = join(OUT, `v5-full-${f.ref}.mp4`);
      ffmpeg(['-i', f.src, ...[s5.box, s5.title, s5.facts].flatMap((i) => ['-loop', '1', '-i', i]), '-filter_complex', graphV5(s5.geom, timingV5(8)), '-map', '[v]', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-t', '8', out]);
      console.log(`full 8 s clip ${f.ref} (${f.src}) → ${out}`);
    }
    return;
  }

  const render = async (f: Frame, stills: { shadow: string; dx: string; dy: string; mask: string; face: string; shadowPad: number; bracket?: string }, graph: string, out: string): Promise<void> => {
    const loop = (i: string): string[] => ['-loop', '1', '-framerate', '30', '-t', '2', '-i', i];
    ffmpeg([...loop(f.file), ...loop(stills.shadow), ...loop(stills.dx), ...loop(stills.dy), ...loop(stills.mask), ...loop(stills.face), ...(stills.bracket ? loop(stills.bracket) : []), '-filter_complex', graph, '-map', '[v]', '-ss', '1.5', '-frames:v', '1', out]);
  };

  // The veil as the reel render sets it: cardTintV3 on the picture under the box's own place.
  const veilFor = (f: Frame) => async (box: { x: number; y: number; w: number; h: number }): Promise<number> => {
    const u = await patch(f.file, box.x, box.y, box.w, box.h);
    return cardTintV3(u.p10, u.p50);
  };

  for (const { label, f } of chosen) {
    const dir = join(work, `v4-${label}-${f.ref}`);
    mkdirSync(dir, { recursive: true });
    const lines = cardLinesV4(f.row, wa, f.short);
    const s = await cardStillsV4(dir, lines, veilFor(f));
    const out = join(OUT, `v4-${label}-${f.ref}.png`);
    await render(f, s, graphV4(s.shadowPad, s.geom), out);
    console.log(`${label.padEnd(6)} ${f.ref} @${f.at}s p50 ${f.p50.toFixed(3)} title "${s.titleLines.join(' / ')}" sizes ${JSON.stringify(s.sizes)} veil ${s.tint} box y ${s.geom.y}..${s.geom.y + s.geom.h} → ${out}`);
  }

  // Side by side: v3 (live) and v4 on the same frame of one home.
  const f = chosen[0]!.f;
  const dir3 = join(work, `v3-${f.ref}`);
  const dir4 = join(work, `v4-sbs-${f.ref}`);
  mkdirSync(dir3, { recursive: true });
  mkdirSync(dir4, { recursive: true });
  const under = await patch(f.file, CARD_V3.x, CARD_V3.y, CARD_V3.w, CARD_V3.h);
  const s3 = await cardStillsV3(dir3, cardLinesV3(f.row, wa, f.short), cardTintV3(under.p10, under.p50));
  const s4 = await cardStillsV4(dir4, cardLinesV4(f.row, wa, f.short), veilFor(f));
  const p3 = join(work, 'sbs-v3.png');
  const p4 = join(work, 'sbs-v4.png');
  await render(f, s3, glassGraph({ shadow: 1, dx: 2, dy: 3, mask: 4, face: 5, shadowPad: s3.shadowPad, sat: 1.25, bright: 0.04 }, CARD_V3), p3);
  await render(f, s4, graphV4(s4.shadowPad, s4.geom), p4);
  const sbs = join(OUT, `v3-vs-v4-${f.ref}.png`);
  await sharp({ create: { width: 2160 + 40, height: 1920, channels: 3, background: '#111' } }).composite([{ input: p3, left: 0, top: 0 }, { input: p4, left: 1080 + 40, top: 0 }]).png().toFile(sbs);
  console.log(`side by side ${f.ref} (v3 left, v4 right) → ${sbs}`);
}

main().catch((e) => {
  console.error(`✗ ${(e as Error).message}`);
  process.exit(1);
});
