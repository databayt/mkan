/**
 * Card v3 preview stills — nothing is uploaded, posted, fetched or written to a database. Takes the finished
 * `<ref>.clean.mp4` of homes already rendered in scripts/crm/.data/tiktok-post/<date>/, reads their rows from that
 * day's queue.json, picks the brightest, the darkest and the busiest frame under the card, and lays the v3 card on
 * each through the real glassGraph (the same ffmpeg graph the reel uses), one PNG per frame.
 *
 *   pnpm tsx scripts/crm/tiktok-v3-preview.ts --out=<dir> [--short=72] [--wa="+250 780 984 777"]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

import type { PostRow } from './tiktok-post-pure';
import { cardStillsV3 } from './tiktok-v3-card';
import { CARD_V3, cardLinesV3, cardTintV3, glassGraph, luminance, quantile } from './tiktok-v2-pure';

const argv = (n: string, d = ''): string => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? d;
const DATA = join(__dirname, '.data', 'tiktok-post');
const OUT = argv('out');
if (!OUT) throw new Error('usage: tiktok-v3-preview.ts --out=<dir>');
const ffmpeg = (args: string[]): void => void execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });

interface Frame {
  ref: string;
  row: PostRow;
  file: string;
  p10: number;
  p50: number;
  busy: number;
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const work = join(OUT, '.work');
  mkdirSync(work, { recursive: true });
  const frames: Frame[] = [];
  const perVideo = new Map<string, { p10s: number[]; p50s: number[] }>();
  for (const day of readdirSync(DATA).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse()) {
    const qf = join(DATA, day, 'queue.json');
    if (!existsSync(qf)) continue;
    const rows = JSON.parse(readFileSync(qf, 'utf8')) as PostRow[];
    for (const row of rows) {
      const ref = row.code?.trim() || `K${row.id}`;
      const mp4 = join(DATA, day, `${ref}.clean.mp4`);
      if (!existsSync(mp4) || perVideo.has(ref)) continue;
      perVideo.set(ref, { p10s: [], p50s: [] });
      for (const t of [1.5, 5, 9, 13, 17, 21, 25, 29]) {
        const file = join(work, `${ref}-${t}.png`);
        try {
          ffmpeg(['-ss', String(t), '-i', mp4, '-frames:v', '1', file]);
        } catch {
          continue;
        }
        if (!existsSync(file)) continue;
        // The patch the card will cover, as the live render measures it.
        const { data, info } = await sharp(file)
          .extract({ left: CARD_V3.x, top: CARD_V3.y, width: CARD_V3.w, height: CARD_V3.h })
          .resize(Math.round(CARD_V3.w / 4), Math.round(CARD_V3.h / 4))
          .removeAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
        const lums: number[] = [];
        for (let i = 0; i < data.length; i += info.channels) lums.push(luminance(data[i]!, data[i + 1]!, data[i + 2]!));
        lums.sort((a, b) => a - b);
        const mean = lums.reduce((s, v) => s + v, 0) / lums.length;
        const busy = Math.sqrt(lums.reduce((s, v) => s + (v - mean) ** 2, 0) / lums.length);
        frames.push({ ref, row, file, p10: quantile(lums, 0.1), p50: quantile(lums, 0.5), busy });
        perVideo.get(ref)!.p10s.push(quantile(lums, 0.1));
        perVideo.get(ref)!.p50s.push(quantile(lums, 0.5));
      }
    }
  }
  if (!frames.length) throw new Error('no cleaned videos found under scripts/crm/.data/tiktok-post');
  const used = new Set<string>();
  const pick = (label: string, by: (f: Frame) => number): { label: string; f: Frame } => {
    const f = [...frames].filter((x) => !used.has(x.ref)).sort((a, b) => by(b) - by(a))[0]!;
    used.add(f.ref);
    return { label, f };
  };
  const chosen = [pick('bright', (f) => f.p50), pick('dark', (f) => -f.p50), pick('busy', (f) => f.busy)];
  const wa = argv('wa', '+250 780 984 777');
  const short = argv('short');
  for (const { label, f } of chosen) {
    // The live render's tint is one number for the whole video: the darkest tenth and the middle over all its frames.
    const v = perVideo.get(f.ref)!;
    const tint = cardTintV3(quantile([...v.p10s].sort((a, b) => a - b), 0.25), quantile([...v.p50s].sort((a, b) => a - b), 0.5));
    const dir = join(work, f.ref);
    mkdirSync(dir, { recursive: true });
    const stills = await cardStillsV3(dir, cardLinesV3(f.row, wa, short ? `No. ${short}` : undefined), tint);
    const out = join(OUT, `v3-${label}-${f.ref}.png`);
    ffmpeg([
      '-loop', '1', '-framerate', '30', '-t', '2', '-i', f.file,
      '-loop', '1', '-framerate', '30', '-t', '2', '-i', stills.shadow,
      '-loop', '1', '-framerate', '30', '-t', '2', '-i', stills.dx,
      '-loop', '1', '-framerate', '30', '-t', '2', '-i', stills.dy,
      '-loop', '1', '-framerate', '30', '-t', '2', '-i', stills.mask,
      '-loop', '1', '-framerate', '30', '-t', '2', '-i', stills.face,
      '-filter_complex', glassGraph({ shadow: 1, dx: 2, dy: 3, mask: 4, face: 5, shadowPad: stills.shadowPad, sat: 1.25, bright: 0.04 }, CARD_V3),
      '-map', '[v]', '-ss', '1.5', '-frames:v', '1', out,
    ]);
    console.log(`${label.padEnd(6)} ${f.ref} tint ${tint} p10 ${f.p10.toFixed(3)} p50 ${f.p50.toFixed(3)} busy ${f.busy.toFixed(3)} contact ${stills.contactShown ? 'shown' : 'caption only'} → ${out}`);
  }
}

main().catch((e) => {
  console.error(`✗ ${(e as Error).message}`);
  process.exit(1);
});
