/**
 * tsx scripts/crm/home-stills.ts — the photos a home came with (a website's, or the stills of a TikTok post with no page video),
 * without those that show a person or a phone number (mkan#170, 2026-12-23). Photos made by tt:photos are not touched.
 *
 *   pnpm exec tsx scripts/crm/home-stills.ts [--limit=50] [--id=K5904,K6394]   dry: what would come off
 *   pnpm exec tsx scripts/crm/home-stills.ts --apply --days=3                  only the homes that arrived in the last days (the sweep)
 *   pnpm exec tsx scripts/crm/home-stills.ts --apply                           take them off, in Twenty first (crm:tiktok-mirror copies it over)
 *
 * A photo comes off when Apple Vision finds a clear face, or when both looks of the reader see a person or a number.
 * The list as it was stays in waState `home-stills:v1:<id>`. The gate then judges what is left.
 */
import { config } from 'dotenv';
config({ override: true, quiet: true });
process.env.PRISMA_QUIET ??= '1';

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { hasHomePhotos } from '../../src/lib/home-photos';
import { AnthropicCap, runAnthropic } from './anthropic-reader';
import { recordRun } from './notify';
import { photoEye } from './tiktok-frames';
import { firstLine } from './tiktok-ocr';
import { parseStills, STILLS_PROMPT } from './tiktok-photos-pure';
import { twentyClient } from './twenty-rest';

const argv = (n: string, d = ''): string => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? d;
const APPLY = process.argv.includes('--apply');
/** Homes read at once: the time goes on the network. */
const AT_ONCE = 4;

interface Home { id: number; sourceListingId: string | null; photoUrls: string[] }
type Record0 = { was: string[]; kept: string[]; at: string };
const links = (urls: string[]) => ({ primaryLinkUrl: urls[0] ?? '', primaryLinkLabel: '', secondaryLinks: urls.slice(1).map((url) => ({ url, label: '' })) });

/** The photos of one home that may stay. A photo that cannot be read stays: a bad line must not empty a page. */
async function clean(h: Home): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'home-stills-'));
  try {
    const got: { url: string; file: string }[] = [];
    for (const [i, url] of h.photoUrls.slice(0, 20).entries()) {
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
      if (!res?.ok) continue;
      const file = join(dir, `${i + 1}.jpg`);
      const pic = await sharp(Buffer.from(await res.arrayBuffer())).rotate().resize(760, 760, { fit: 'inside' }).jpeg({ quality: 84 }).toBuffer().catch(() => null);
      if (!pic) continue;
      writeFileSync(file, pic);
      got.push({ url, file });
    }
    if (!got.length) return h.photoUrls;
    const seen = JSON.parse(execFileSync(photoEye(), got.map((g) => g.file), { encoding: 'utf8', timeout: 120_000 })) as { faces?: [number, number][] }[];
    const files = got.map((g) => g.file);
    const look = async () => parseStills(await runAnthropic({ prompt: STILLS_PROMPT(files.length), images: files, maxTokens: 2500 }), files.length);
    const [a, b] = await Promise.all([look(), look()]);
    if (!a || !b) throw new Error('the reader did not answer for every photo');
    // A face under a hundredth of the picture is a poster on a wall as often as a person.
    const off = new Set(got.filter((_, i) => (a[i] && b[i]) || seen[i]?.faces?.some(([c, area]) => c > 0.5 && area > 0.01)).map((g) => g.url));
    return h.photoUrls.filter((u) => !off.has(u));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function save(h: Home, kept: string[]): Promise<void> {
  const { db } = await import('../../src/lib/db');
  const key = `home-stills:v1:${h.id}`;
  const before = (await db.waState.findUnique({ where: { key } }))?.value as unknown as Record0 | undefined;
  const value = { was: before?.was ?? h.photoUrls, kept, at: new Date().toISOString() };
  await db.waState.upsert({ where: { key }, create: { key, value }, update: { value } });
  if (kept.length === h.photoUrls.length) return;
  const res = await twentyClient().rest<{ data?: { homes?: { id: string }[] } }>('GET', `homes?limit=2&depth=0&filter=${encodeURIComponent(`sourceId[eq]:"${h.sourceListingId}"`)}`);
  for (const crm of res.data?.homes ?? []) await twentyClient().rest('PATCH', `homes/${crm.id}`, { photoUrls: links(kept), coverPhotoUrl: links(kept.slice(0, 1)), photoCount: kept.length });
  await db.listing.update({ where: { id: h.id }, data: { photoUrls: kept }, select: { id: true } });
}

async function main(): Promise<void> {
  const { db } = await import('../../src/lib/db');
  const ids = argv('id').split(',').filter(Boolean).map((r) => Number(r.replace(/^K/i, '')));
  const days = Number(argv('days', '0'));
  const rows = await db.listing.findMany({
    where: { source: { in: ['TIKTOK', 'WEB', 'FACEBOOK'] as never }, videoUrl: null, lostAt: null, ...(ids.length ? { id: { in: ids } } : { isPublished: true }), ...(days ? { createdAt: { gte: new Date(Date.now() - days * 86_400_000) } } : {}) },
    select: { id: true, sourceListingId: true, photoUrls: true }, orderBy: { id: 'desc' },
  });
  const notes = new Map((await db.waState.findMany({ where: { key: { startsWith: 'home-stills:v1:' } } })).map((r) => [r.key.split(':')[2], r.value as unknown as Record0]));
  const todo = rows
    .filter((h) => h.photoUrls.length && !hasHomePhotos(h.photoUrls) && (ids.length || notes.get(String(h.id))?.kept.join() !== h.photoUrls.join()))
    .slice(0, Number(argv('limit', '1000')));
  let off = 0, homes = 0, short = 0, failed = 0, capped = false;
  const work = async (): Promise<void> => {
    for (let h = todo.shift(); h && !capped; h = todo.shift()) {
      try {
        const kept = await clean(h);
        const gone = h.photoUrls.filter((u) => !kept.includes(u));
        if (gone.length) {
          homes++;
          off += gone.length;
          if (kept.length < 3) short++;
          console.log(`K${h.id}: ${gone.length} of ${h.photoUrls.length} off: ${gone.map((u) => u.split('/').pop()).join(', ')}`);
        }
        if (APPLY) await save(h, kept);
      } catch (e) {
        if (e instanceof AnthropicCap) capped = true;
        failed++;
        console.error(`K${h.id}: error: ${firstLine(e)}`);
      }
    }
  };
  const total = todo.length;
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  const line = `${total} homes read, ${off} photos off in ${homes}, ${short} left with fewer than 3${failed ? `, ${failed} failed` : ''}${capped ? ' · the month\'s Claude cap is reached' : ''}`;
  console.log(line + (APPLY ? '' : ' (dry run: pass --apply)'));
  if (APPLY) {
    if (homes) await (await import('./listings-gate-run')).runGate({ apply: true, quiet: true });
    await recordRun('home-stills', failed * 2 <= total, line);
  }
  await db.$disconnect();
}

main().catch((e) => {
  console.error(`❌ ${firstLine(e)}`);
  process.exit(1);
});
