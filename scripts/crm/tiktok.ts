/**
 * The TikTok lane — Kigali rentals posted as TikTok videos → the mkan CRM.
 *
 *   pnpm crm:tiktok-discover [--seeds-only|--search-only] [--query="…"|--queries=3] [--max-age=7] [--per-seed=30]
 *   pnpm crm:tiktok-fetch    [--limit=N] [--max-age=7]         metadata + 8 frames + transcript, mp4 deleted
 *   pnpm crm:tiktok-read     [--read-limit=N] [--reader=groq|claude]  newest first; Groq vision (free tier) by default
 *   pnpm crm:tiktok-upsert   [--limit=N] [--apply]              frames → S3, host + home (VETTING) + note → Twenty
 *   pnpm crm:tiktok          [--limit=N] [--fetch-limit=N] [--read-limit=N] [--apply] [--notify]
 *                                                              all four, then the /find lead mirror (with --apply)
 *   pnpm crm:tiktok-status                                      the ledger, by state and skip reason
 *   pnpm crm:tiktok-seeds    [--add=a,b] [--promote=h] [--ignore=h] [--vet [--limit=N] [--apply]]
 *                                                              --vet reads each proposed account's own captions: rentals → seed, none → ignored
 *   pnpm crm:tiktok-requeue                                     skipped-by-caption rows today's gate passes → back to fetch
 *   pnpm crm:tiktok-settle   [--apply]                          SUSPECTED duplicate homes → DUPLICATE of the first copy
 *   pnpm crm:tiktok-settle --own [--apply]                    homes read from our own page's posts → DUPLICATE
 *   pnpm crm:tiktok-posts    [--apply]                          one Twenty `tiktokPost` per read video (run does it too)
 *
 * Discovery never logs in to TikTok: an account's public videos come from
 * yt-dlp, new accounts and videos from a public web search. Accounts found by
 * search are only PROPOSED as seeds — a human promotes them.
 *
 * The local stages (discover, fetch, read) only write the gitignored ledger
 * under scripts/crm/.data/tiktok/. `upsert` is the only stage that writes
 * anywhere shared (S3 + Twenty), and it is a dry run unless `--apply`.
 * Every stage is idempotent: re-run after a network drop and it resumes.
 *
 * Nothing here publishes. A TikTok home lands at VETTING; going live is the
 * same human `live` word as the Slack lane. Documented at kun.databayt.org/docs/scrape.
 */
import { config } from 'dotenv';
config({ override: true });
// The mirror opens Prisma; its per-query log was 1,405 lines of sweep.log a day.
process.env.PRISMA_QUIET ??= '1';

import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { ANTHROPIC_VISION_MODEL, AnthropicCap, anthropicKey, monthSpend, MONTHLY_CAP_USD, runAnthropic } from './anthropic-reader';
import { runClaude } from './claude-reader';
import { GROQ_VISION_MODEL, GroqLimit, runGroq } from './groq-reader';
import { postToMkan, recordRun } from './notify';
import { mirrorLeads } from './tiktok-mirror';
import { errorText } from './error-text';
import { phonesFromTwenty, twentyPhones } from '../../src/lib/phone';
import { twentyClient } from './twenty-rest';
import { TIKTOK_PROMPT_VERSION, buildTikTokPrompt } from './tiktok-read-prompt';
import {
  SEARCH_QUERIES,
  vetVerdict,
  dupKey,
  frameTimes,
  homeBody,
  hostBody,
  looksLikeRental,
  parseTikTokRead,
  phonesFor,
  propertyFramePaths,
  skipReasonFor,
  tiktokVideosIn,
  unitReads,
  captionCarriesFacts,
  NOT_A_RENTAL_CAPTION,
  SEED_PAUSE_STREAK,
  isNetworkMiss,
  byPriority,
  readPriority,
  requeueable,
  rwandaPhonesInText,
  seedIsDue,
  shouldPromote,
  isOwnAccount,
  postBody,
  wantsPost,
  adText,
  brokerProfile,
  hostProfilePatch,
  ocrText,
  propertyFramesByOcr,
  tiktokIdTime,
  fetchBudget,
  needsTranscript,
  type SeedRow,
  type TikTokRead,
  type VideoRow,
} from './tiktok-pure';

// ── argv ─────────────────────────────────────────────────────────────────────
const argv = (n: string, d = ''): string => {
  const h = process.argv.find((a) => a.startsWith(`--${n}=`));
  return h ? h.split('=').slice(1).join('=') : d;
};
const flag = (n: string): boolean => process.argv.includes(`--${n}`);
const APPLY = flag('apply');
const LIMIT = Number(argv('limit', '0')) || Infinity;
// Fetch and read used to share one limit and both took the OLDEST rows first,
// so a 148-video read backlog never shrank and nothing was read the day it was
// fetched. Each stage now has its own budget, and read takes the newest first.
const FETCH_LIMIT = Number(argv('fetch-limit', '0')) || LIMIT;
const READ_LIMIT = Number(argv('read-limit', '0')) || LIMIT;
// The Claude API (included Max credits, capped) reads when a key is stored;
// Groq's free tier is the fallback, and takes over mid-run if the cap is hit.
let READER = (argv('reader') || process.env.TIKTOK_READER || (anthropicKey() ? 'anthropic' : 'groq')).trim() as 'groq' | 'claude' | 'anthropic';
/** Frames the API reader sees, each whole at 720px — no strips, no gaps. */
const API_FRAMES = 6;
const MAX_FETCH_ATTEMPTS = 3;
/**
 * Groq's free vision tier: at most 3 images a request, 7,000 input tokens a
 * minute, and it budgets ~2,050 tokens per image whatever its size (measured
 * 2026-10-18: 3 images + the prompt was "Requested 7224"). So the reader gets
 * 6 frames as 2 strips of 3, and reads are spaced to stay under the minute.
 */
const GROQ_IMAGES = 2;
const PER_IMAGE = 3;
const GROQ_FRAMES = GROQ_IMAGES * PER_IMAGE;
/** Per image sent: one strip is ~half the minute's tokens, two are most of it. */
const GROQ_GAP_PER_IMAGE_MS = Number(argv('groq-gap', '45000')) / GROQ_IMAGES;
/** Text-only reads of fact-rich captions — a separate daily quota from the vision model. */
const GROQ_TEXT_MODEL = (process.env.TIKTOK_GROQ_TEXT_MODEL ?? '').trim() || 'openai/gpt-oss-120b';
// 30 days (was 7 until 2026-10-25): Kigali rentals stay on the market for weeks,
// and the reader keeps up now that most reads are text (the frames' OCR).
const MAX_AGE_DAYS = Number(argv('max-age', '30'));
const DELAY_MS = Number(argv('delay', '4000'));
const cmd = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'help';

const DATA = join(process.cwd(), 'scripts/crm/.data/tiktok');
const VIDEOS = join(DATA, 'videos.json');
const SEEDS = join(DATA, 'seeds.json');
const FRAMES = join(DATA, 'frames');
const TMP = join(DATA, 'tmp');
/** tiktok-post.ts fetchSource's cache: the daily intake leaves each fetched video here for `tt:web`. */
const WEB_SRC = join(process.cwd(), 'scripts/crm/.data/tiktok-post/src');
const LOCK = join(DATA, 'run.lock');
/** How many videos the last read stage got through — the next fetch is sized to it. */
const CAPACITY = join(DATA, 'capacity.json');
const READER_MODEL = (process.env.TIKTOK_READER_MODEL ?? '').trim() || 'sonnet';
const ASR_PY = (process.env.TIKTOK_ASR_PYTHON ?? '').trim() || join(homedir(), '.local/share/uv/tools/mlx-whisper/bin/python');
const ASR_SCRIPT = (process.env.TIKTOK_ASR_SCRIPT ?? '').trim() || join(homedir(), '.claude/skills/edit/scripts/media/asr_batch.py');
const ASR_MODEL = 'mlx-community/whisper-large-v3-turbo';
/** Apple Vision OCR (scripts/crm/ocr-frames.swift), compiled once into the gitignored data dir. */
const OCR_SRC = join(process.cwd(), 'scripts/crm/ocr-frames.swift');
const OCR_BIN = join(process.cwd(), 'scripts/crm/.data/bin/ocr-frames');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();

/** What this run did, for the Slack summary — including what went wrong. */
const runStats = {
  seedsListed: 0,
  seedsFailed: 0,
  seedsPaused: [] as string[],
  seedsPromoted: [] as string[],
  discovered: 0,
  requeued: 0,
  fetched: 0,
  read: 0,
  oneStrip: 0,
  /** Reads answered from the caption + OCR alone, no images sent. */
  textReads: 0,
  twoStrips: 0,
  readStopped: '' as string,
  readLeft: 0,
  merged: 0,
  mirroredNew: 0,
  posts: 0,
  mirroredChanged: 0,
};

// ── the ledger ───────────────────────────────────────────────────────────────
function readJson<T>(file: string, empty: T): T {
  if (!existsSync(file)) return empty;
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}
function writeJson(file: string, value: unknown): void {
  mkdirSync(DATA, { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2));
  renameSync(`${file}.tmp`, file);
}
const loadVideos = () => readJson<Record<string, VideoRow>>(VIDEOS, {});
const saveVideos = (v: Record<string, VideoRow>) => writeJson(VIDEOS, v);
const loadSeeds = () => readJson<Record<string, SeedRow>>(SEEDS, {});
const saveSeeds = (s: Record<string, SeedRow>) => writeJson(SEEDS, s);
const tooOld = (ts: number | null | undefined) => ts != null && Date.now() / 1000 - ts > MAX_AGE_DAYS * 86400;

function ytdlp(args: string[]): string {
  try {
    return execFileSync('yt-dlp', ['--no-warnings', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120_000, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    // "Command failed" alone says nothing — the reason (network, 403, removed video) is yt-dlp's last stderr line.
    const err = String((e as { stderr?: string }).stderr ?? '').trim().split('\n').pop();
    throw new Error(`yt-dlp: ${err || (e as Error).message.split('\n')[0]}`);
  }
}

/**
 * The Kigali link drops for minutes at a time (and the Mac sleeps). A stage that
 * keeps going through a drop burns its whole queue into errors — the 2026-10-13
 * backlog run did, 337 of 355. So each video first checks DNS for the host it is
 * about to need, waits out a drop for up to 30 minutes, then stops the stage.
 */
async function waitForNetwork(host: string): Promise<void> {
  const { lookup } = await import('node:dns/promises');
  for (let waited = 0; ; waited += 60) {
    try {
      await lookup(host);
      if (waited) console.log(`  … ${host} reachable again after ${waited / 60} min`);
      return;
    } catch {
      if (waited >= 30 * 60) throw new NetworkDown(host);
      if (!waited) console.warn(`  … ${host} does not resolve — waiting for the network (up to 30 min)`);
      await sleep(60_000);
    }
  }
}
class NetworkDown extends Error {
  constructor(host: string) {
    super(`network down: ${host} has not resolved for 30 min — stopping this stage; re-run resumes`);
  }
}

// ── discover ─────────────────────────────────────────────────────────────────
/**
 * An account's recent videos. yt-dlp's `@handle` page extractor broke
 * ("Unable to extract secondary user ID", every seed, every run since ~10-13);
 * `tiktokuser:<secUid>` still lists. The secUid comes from any one video of the
 * account — the ledger always has one, since that is how the seed was found.
 */
function listSeed(handle: string, seed: SeedRow, videos: Record<string, VideoRow>): { entries?: unknown[] } {
  const list = (target: string) => JSON.parse(ytdlp(['--flat-playlist', '-J', '--playlist-end', argv('per-seed', '30'), target]));
  if (seed.channelId) return list(`tiktokuser:${seed.channelId}`);
  try {
    const json = list(`https://www.tiktok.com/@${handle}`);
    // The @handle page works only some days: keep the secUid while it does.
    const id = json.channel_id ?? (typeof json.id === 'string' && json.id.startsWith('MS4w') ? json.id : undefined);
    if (id) seed.channelId = id;
    return json;
  } catch (e) {
    const known = Object.values(videos).find((v) => v.handle === handle && v.meta?.channelId)?.meta?.channelId;
    // Accounts promoted from search often have no video in the ledger (their
    // hits were stale): the hit that found them still gives the secUid.
    const sample = Object.values(videos).find((v) => v.handle === handle)?.url ?? seed.sampleUrl;
    const channelId = known ?? (sample ? (JSON.parse(ytdlp(['-J', sample])).channel_id as string | undefined) : undefined);
    if (!channelId) throw e;
    seed.channelId = channelId;
    return list(`tiktokuser:${channelId}`);
  }
}

/**
 * TikTok's own search, in the TikTok jobs' own headless Chrome (tiktok-browser.ts, :9223, signed
 * in as @mkan.rw — the same one the daily upload uses). The web engines answer
 * two queries a run before blocking (DuckDuckGo 202, Brave never once since 10-20), so search
 * added 0–5 videos a day; TikTok's own results are where Kigali brokers actually are. One phrase
 * a run, a few scrolls, one hidden page opened and closed. Null when that Chrome will not come up,
 * or TIKTOK_VAULT_SEARCH=off.
 */
async function vaultSearch(q: string): Promise<string | null> {
  if ((process.env.TIKTOK_VAULT_SEARCH ?? '').trim() === 'off') return null;
  // The TikTok jobs' own headless Chrome (tiktok-browser.ts) — never Abdout's vault, never a tab in front of him.
  // Search needs no login. A Chrome that will not wake or attach skips the search, not the run.
  const { openTikTok, ttPage } = await import('./tiktok-browser');
  let browser: Awaited<ReturnType<typeof openTikTok>>['browser'];
  try {
    ({ browser } = await openTikTok());
  } catch (e) {
    console.warn(`  · tiktok search skipped: ${(e as Error).message.split('\n')[0]!.slice(0, 120)}`);
    return null;
  }
  try {
    const page = await ttPage(browser);
    try {
      await page.goto(`https://www.tiktok.com/search/video?q=${encodeURIComponent(q)}`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      await page.waitForTimeout(4_000);
      for (let i = 0; i < 6; i++) {
        await page.mouse.wheel(0, 2_400);
        await page.waitForTimeout(1_500 + Math.floor(Math.random() * 1_200));
      }
      // Absolute hrefs, so tiktokVideosIn reads them the same way it reads an engine's page.
      const links = await page.$$eval('a[href*="/video/"]', (as) => as.map((a) => (a as HTMLAnchorElement).href));
      return links.join('\n');
    } finally {
      await page.close().catch(() => {});
    }
  } catch (e) {
    console.warn(`  · tiktok search failed: ${(e as Error).message.slice(0, 120)}`);
    return null;
  } finally {
    await browser.close().catch(() => {}); // detaches; the TikTok Chrome keeps running
  }
}

async function discover(): Promise<void> {
  const videos = loadVideos();
  const seeds = loadSeeds();
  const before = Object.keys(videos).length;
  // Our own page as a seed (promoted 11-02 by vet): settle it as ignored, once, loudly.
  for (const [handle, seed] of Object.entries(seeds)) {
    if (seed.status !== 'ignored' && isOwnAccount(handle, seed.channelId)) {
      Object.assign(seed, { status: 'ignored', vet: 'our own page' });
      console.log(`  × @${handle} is our own page — ignored as a seed`);
    }
  }
  const add = (v: { handle: string; videoId: string; url: string }, via: VideoRow['via'], query?: string) => {
    // An ignored account kept coming back through search (@rentzen.co, 10-20); our own page never enters.
    if (videos[v.videoId] || seeds[v.handle]?.status === 'ignored' || isOwnAccount(v.handle, seeds[v.handle]?.channelId)) return false;
    // Search hits carry no date; the id does. Months-old posts never enter the queue.
    if (tooOld(tiktokIdTime(v.videoId))) return false;
    videos[v.videoId] = { videoId: v.videoId, url: v.url, handle: v.handle, via, query, discoveredAt: now(), state: 'discovered' };
    return true;
  };

  if (!flag('search-only')) {
    const active = Object.entries(seeds).filter(([, s]) => seedIsDue(s)).map(([h]) => h);
    const paused = Object.values(seeds).filter((s) => s.status === 'paused').length;
    console.log(`\nseeds: ${active.length} account(s) to list${paused ? ` (${paused} paused, re-tried weekly)` : ''}`);
    for (const handle of active) {
      const seed = seeds[handle]!;
      try {
        const json = listSeed(handle, seed, videos);
        let fresh = 0;
        let stale = 0;
        for (const e of (json.entries ?? []) as { id: string; timestamp?: number }[]) {
          if (tooOld(e.timestamp)) {
            stale++;
            continue;
          }
          if (add({ handle, videoId: e.id, url: `https://www.tiktok.com/@${handle}/video/${e.id}` }, 'seed')) fresh++;
        }
        if (seed.status === 'paused') {
          console.log(`  @${handle}: listed again — un-paused`);
          seed.status = 'active';
          delete seed.pausedAt;
          delete seed.pausedReason;
        }
        Object.assign(seed, { failStreak: 0, lastListedAt: now() });
        runStats.seedsListed++;
        console.log(`  @${handle}: +${fresh} new${stale ? ` · ${stale} older than ${MAX_AGE_DAYS}d` : ''}`);
      } catch (e) {
        const reason = (e as Error).message.split('\n')[0]!.slice(0, 160);
        if (isNetworkMiss((e as Error).message)) {
          // The link, not the account: no streak, no pause — it is listed again next run.
          console.warn(`  ~ @${handle}: network miss, not counted — ${reason}`);
          await sleep(DELAY_MS / 2);
          continue;
        }
        seed.failStreak = (seed.failStreak ?? 0) + 1;
        runStats.seedsFailed++;
        console.warn(`  ! @${handle} (${seed.failStreak} run(s) in a row): ${reason}`);
        // Private, renamed or gone: stop warning daily, look again in a week.
        if (seed.failStreak >= SEED_PAUSE_STREAK) {
          if (seed.status === 'active') runStats.seedsPaused.push(handle);
          Object.assign(seed, { status: 'paused', pausedAt: now(), pausedReason: reason });
        }
      }
      await sleep(DELAY_MS / 2);
    }
  }

  if (!flag('seeds-only')) {
    // A few phrases per run, rotating by half-day: the engines rate-limit after
    // two or three queries, and the 06:00 and 18:00 runs each take the next ones.
    const perRun = Number(argv('queries', '3'));
    const day = Math.floor(Date.now() / 43_200_000);
    const queries = argv('query')
      ? [argv('query')]
      : Array.from({ length: Math.min(perRun, SEARCH_QUERIES.length) }, (_, i) => SEARCH_QUERIES[(day * perRun + i) % SEARCH_QUERIES.length]);
    const hits = new Map<string, number>();
    const sampleFor = new Map<string, string>();
    console.log(`\nsearch: ${queries.length} quer${queries.length === 1 ? 'y' : 'ies'}`);
    // DuckDuckGo answers two or three queries, then serves its bot "anomaly"
    // page (HTTP 202); Brave answers the rest. Measured 2026-10-12 — Bing, Yahoo,
    // Startpage and Mojeek return no TikTok URLs to a plain fetch at all.
    const engines = [
      { name: 'duckduckgo', url: (q: string) => `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, blocked: false },
      { name: 'brave', url: (q: string) => `https://search.brave.com/search?q=${encodeURIComponent(q)}`, blocked: false },
    ];
    // TikTok's own search first: one phrase a run, on its own rotation through the same list.
    const tiktokQueries = argv('query') ? [] : Array.from({ length: Number(argv('tiktok-queries', '1')) }, (_, i) => SEARCH_QUERIES[(day + 17 + i) % SEARCH_QUERIES.length]!);
    for (const q of tiktokQueries) {
      const html = await vaultSearch(q);
      if (html == null) break;
      const found = tiktokVideosIn(html);
      let fresh = 0;
      for (const v of found) {
        if (add(v, 'search', q)) fresh++;
        hits.set(v.handle, (hits.get(v.handle) ?? 0) + 1);
        sampleFor.set(v.handle, v.url);
      }
      console.log(`  "${q}" (tiktok): ${found.length} video(s) from ${new Set(found.map((v) => v.handle)).size} account(s), +${fresh} new`);
    }
    for (const q of queries) {
      const engine = engines.find((e) => !e.blocked);
      if (!engine) {
        console.warn('  ! every search engine is blocking — stopping search; seeds still run');
        break;
      }
      try {
        const res = await fetch(engine.url(`site:tiktok.com ${q}`), { headers: { 'User-Agent': UA } });
        const html = await res.text();
        if ((res.status === 202 || res.status === 429 || /anomaly|captcha/i.test(html.slice(0, 20_000))) && !tiktokVideosIn(html).length) {
          engine.blocked = true;
          console.warn(`  · ${engine.name} is blocking (HTTP ${res.status}) — switching engine`);
          queries.push(q); // retry this phrase on the next engine
          continue;
        }
        const found = tiktokVideosIn(html);
        let fresh = 0;
        for (const v of found) {
          if (add(v, 'search', q)) fresh++;
          hits.set(v.handle, (hits.get(v.handle) ?? 0) + 1);
          sampleFor.set(v.handle, v.url);
        }
        console.log(`  "${q}" (${engine.name}): ${found.length} video(s), +${fresh} new${res.ok ? '' : ` (HTTP ${res.status})`}`);
      } catch (e) {
        console.warn(`  ! "${q}": ${(e as Error).message}`);
      }
      await sleep(DELAY_MS);
    }
    let proposed = 0;
    for (const [handle, n] of hits) {
      if (isOwnAccount(handle)) continue;
      if (seeds[handle]) {
        seeds[handle].hits = Math.max(seeds[handle].hits ?? 0, n);
        seeds[handle].sampleUrl ??= sampleFor.get(handle);
      } else {
        seeds[handle] = { status: 'proposed', from: 'search', addedAt: now(), hits: n, sampleUrl: sampleFor.get(handle) };
        proposed++;
      }
    }
    if (proposed) console.log(`  ${proposed} new account(s) proposed as seeds — review with \`pnpm crm:tiktok-seeds\``);
  }

  // Proposals are settled by reading their own captions, a few per run.
  if (!flag('search-only') && !argv('query')) {
    saveSeeds(seeds);
    const v = vetSeeds(Number(argv('vet', '12')), true);
    runStats.seedsPromoted.push(...v.promoted);
    Object.assign(seeds, loadSeeds());
  }
  // A proposal that search keeps finding and that already gave a real home is a seed.
  const homesBy = new Map<string, number>();
  for (const v of Object.values(videos)) if (v.state === 'upserted') homesBy.set(v.handle, (homesBy.get(v.handle) ?? 0) + 1);
  for (const [handle, seed] of Object.entries(seeds)) {
    if (!shouldPromote(seed, homesBy.get(handle) ?? 0, handle)) continue;
    seed.status = 'active';
    runStats.seedsPromoted.push(handle);
    console.log(`  ↑ @${handle} promoted to seed (${seed.hits} search hits, ${homesBy.get(handle)} home(s))`);
  }

  saveVideos(videos);
  saveSeeds(seeds);
  runStats.discovered = Object.keys(videos).length - before;
  console.log(`\ndiscover: ${runStats.discovered} new video(s), ${Object.keys(videos).length} in the ledger.`);
}

// ── requeue ──────────────────────────────────────────────────────────────────
const isSeed = (seeds: Record<string, SeedRow>, handle: string) => seeds[handle]?.status === 'active' || seeds[handle]?.status === 'paused';

/**
 * Put back what an older caption gate skipped, drop queued rows of ignored
 * accounts, and clear errors nothing will retry (status counted 129 of them).
 * Runs at the start of every `run`; idempotent.
 */
function requeue(): void {
  const videos = loadVideos();
  const seeds = loadSeeds();
  let back = 0;
  let dropped = 0;
  let rejudged = 0;
  for (const row of Object.values(videos)) {
    if (requeueable(row, isSeed(seeds, row.handle), MAX_AGE_DAYS)) {
      Object.assign(row, { state: 'discovered' });
      delete row.skipReason;
      delete row.error;
      delete row.attempts;
      back++;
      continue;
    }
    // A read the old rules skipped (the Norvege flat "outside Kigali") that the
    // gazetteer-first rules keep goes on to upsert — no second read needed.
    if (row.state === 'skipped' && row.read && /^outside Kigali/.test(row.skipReason ?? '') && !skipReasonFor(row.read, { caption: row.meta?.caption ?? '' })) {
      Object.assign(row, { state: 'read' });
      delete row.skipReason;
      rejudged++;
      continue;
    }
    if ((row.state === 'discovered' || row.state === 'fetched') && seeds[row.handle]?.status === 'ignored') {
      Object.assign(row, { state: 'skipped', skipReason: 'account ignored' });
      rmSync(join(FRAMES, row.videoId), { recursive: true, force: true });
      dropped++;
    }
    if (row.error && (row.state === 'skipped' || row.state === 'upserted' || row.state === 'failed')) delete row.error;
  }
  saveVideos(videos);
  runStats.requeued = back;
  console.log(`\nrequeue: ${back} skipped row(s) back to fetch (the caption gate now passes them)${rejudged ? ` · ${rejudged} read(s) the gazetteer now keeps` : ''}${dropped ? ` · ${dropped} queued row(s) of ignored accounts dropped` : ''}`);
}

/** Frames of rows that are done (uploaded to S3, skipped or failed) — 121 MB on 10-20. */
function pruneFrames(): void {
  if (!existsSync(FRAMES)) return;
  const videos = loadVideos();
  let n = 0;
  for (const id of readdirSync(FRAMES)) {
    const st = videos[id]?.state;
    if (st === 'fetched' || st === 'read' || st === 'discovered') continue;
    rmSync(join(FRAMES, id), { recursive: true, force: true });
    n++;
  }
  if (n) console.log(`frames: ${n} finished video folder(s) removed`);
}

// ── fetch ────────────────────────────────────────────────────────────────────
function transcribe(wavs: string[]): Record<string, string> {
  if (!wavs.length) return {};
  if (!existsSync(ASR_PY) || !existsSync(ASR_SCRIPT)) {
    console.warn(`  ! no whisper (${!existsSync(ASR_PY) ? ASR_PY : ASR_SCRIPT}) — continuing without transcripts`);
    return {};
  }
  const job = join(TMP, 'asr-job.json');
  writeFileSync(job, JSON.stringify({ model: ASR_MODEL, files: wavs }));
  const proc = spawnSync(ASR_PY, [ASR_SCRIPT, job], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 30 * 60_000 });
  if (proc.status !== 0) {
    console.warn(`  ! whisper failed: ${(proc.stderr || '').split('\n').filter(Boolean).pop()?.slice(0, 160)}`);
    return {};
  }
  return JSON.parse(proc.stdout.trim().split('\n').pop() || '{}');
}

/**
 * The text burned into each frame, read on the Mac (Apple Vision: free,
 * offline, ~20 ms a frame once warm). Brokers put the price, rooms, place and
 * phone on screen, so with this most posts read as text and the vision quota
 * is kept for the ads whose facts are only in the pictures.
 */
function ocrFrames(frames: string[]): string[] | undefined {
  if (!frames.length) return [];
  try {
    if (!existsSync(OCR_BIN) || statSync(OCR_BIN).mtimeMs < statSync(OCR_SRC).mtimeMs) {
      mkdirSync(join(OCR_BIN, '..'), { recursive: true });
      execFileSync('swiftc', ['-O', OCR_SRC, '-o', OCR_BIN], { stdio: 'pipe' });
    }
    const out = JSON.parse(execFileSync(OCR_BIN, frames, { encoding: 'utf8', timeout: 120_000 })) as Record<string, string>;
    return frames.map((f) => out[f] ?? '');
  } catch (e) {
    console.warn(`  ! OCR failed: ${(e as Error).message.split('\n')[0]!.slice(0, 160)} — reading from the frames instead`);
    return undefined;
  }
}

/**
 * A photo-mode post (a slideshow) has no video stream — yt-dlp offers only its
 * music, and ffmpeg failed on it until the row was given up. Its cover images
 * still show the house and often the price card.
 */
async function photoModeFrames(j: { thumbnails?: { url?: string; width?: number }[]; thumbnail?: string }, dir: string): Promise<string[]> {
  const urls = [...new Set([...(j.thumbnails ?? []).sort((a, b) => (b.width ?? 0) - (a.width ?? 0)).map((t) => t.url), j.thumbnail].filter((u): u is string => !!u))];
  const out: string[] = [];
  for (const url of urls.slice(0, 3)) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) continue;
      const raw = join(dir, `cover${out.length + 1}.img`);
      writeFileSync(raw, Buffer.from(await res.arrayBuffer()));
      const jpg = join(dir, `${out.length + 1}.jpg`);
      execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', raw, '-frames:v', '1', '-vf', 'scale=720:-2', '-q:v', '3', jpg]);
      rmSync(raw, { force: true });
      if (existsSync(jpg)) out.push(jpg);
    } catch {
      /* next cover */
    }
  }
  return out;
}

async function fetchStage(): Promise<void> {
  const videos = loadVideos();
  const seeds = loadSeeds();
  // Already-queued rows the id dates as stale are dropped without a network call.
  let staleById = 0;
  for (const v of Object.values(videos)) {
    if (v.state !== 'discovered' || !tooOld(v.meta?.timestamp ?? tiktokIdTime(v.videoId))) continue;
    Object.assign(v, { state: 'skipped', skipReason: `older than ${MAX_AGE_DAYS} days` });
    staleById++;
  }
  const queued = Object.values(videos).filter((v) => v.state === 'fetched').length;
  // Text reads (caption + OCR) carry no vision cost, so the floor is the old
  // vision-only day (~30), not 10.
  const capacity = READER === 'groq' ? Math.max(30, readJson<{ reads?: number }>(CAPACITY, {}).reads ?? 30) : READ_LIMIT === Infinity ? FETCH_LIMIT : READ_LIMIT;
  const budget = FETCH_LIMIT === Infinity ? Infinity : fetchBudget(FETCH_LIMIT, capacity, queued);
  const queue = Object.values(videos)
    .filter((v) => v.state === 'discovered')
    .sort((a, b) => b.videoId.localeCompare(a.videoId)) // TikTok ids grow with time: newest first
    .slice(0, budget === Infinity ? undefined : budget);
  console.log(`\nfetch: ${queue.length} video(s) to fetch${budget !== Infinity ? ` (reader takes ~${capacity}, ${queued} already queued)` : ''}${staleById ? ` · ${staleById} dated stale by id, dropped unfetched` : ''}`);
  mkdirSync(TMP, { recursive: true });
  const BATCH = 10;
  for (let i = 0; i < queue.length; i += BATCH) {
    const batch = queue.slice(i, i + BATCH);
    const wavFor = new Map<string, string>();
    for (const row of batch) {
      const mp4 = join(TMP, `${row.videoId}.mp4`);
      await waitForNetwork('www.tiktok.com');
      try {
        const j = JSON.parse(ytdlp(['-J', row.url]));
        row.meta = {
          caption: (j.description ?? j.title ?? '').trim(),
          uploader: j.uploader ?? row.handle,
          channel: j.channel ?? null,
          timestamp: j.timestamp ?? null,
          duration: j.duration ?? null,
          views: j.view_count ?? null,
          channelId: j.channel_id ?? null,
        };
        if (tooOld(row.meta.timestamp)) {
          Object.assign(row, { state: 'skipped', skipReason: `older than ${MAX_AGE_DAYS} days` });
          delete row.error;
          continue;
        }
        if (!looksLikeRental(row.meta.caption, isSeed(seeds, row.handle))) {
          Object.assign(row, { state: 'skipped', skipReason: NOT_A_RENTAL_CAPTION });
          delete row.error;
          continue;
        }
        const dir = join(FRAMES, row.videoId);
        mkdirSync(dir, { recursive: true });
        if (!((j.formats ?? []) as { vcodec?: string }[]).some((f) => f.vcodec && f.vcodec !== 'none')) {
          row.frames = await photoModeFrames(j, dir);
          if (!row.frames.length) throw new Error('photo-mode post: no cover image could be fetched');
          row.ocr = ocrFrames(row.frames);
          Object.assign(row, { photoMode: true, transcript: '', state: 'fetched' });
          delete row.error;
          runStats.fetched++;
          console.log(`  ✓ ${row.videoId} @${row.handle} · photo mode, ${row.frames.length} cover(s) · ${row.meta.caption.slice(0, 70).replace(/\n/g, ' ')}`);
          continue;
        }
        ytdlp(['-q', '-f', 'b[ext=mp4]/b', '-o', mp4, row.url]);
        const dur = row.meta.duration || Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp4], { encoding: 'utf8' }));
        row.frames = [];
        frameTimes(dur).forEach((t, k) => {
          const out = join(dir, `${k + 1}.jpg`);
          execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-ss', String(t), '-i', mp4, '-frames:v', '1', '-vf', 'scale=720:-2', '-q:v', '3', out]);
          if (existsSync(out)) row.frames!.push(out);
        });
        row.ocr = ocrFrames(row.frames);
        if (needsTranscript(adText(row))) {
          const wav = join(TMP, `${row.videoId}.wav`);
          execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', mp4, '-vn', '-ac', '1', '-ar', '16000', wav]);
          wavFor.set(row.videoId, wav);
        } else {
          Object.assign(row, { transcript: '', state: 'fetched' });
          runStats.fetched++;
        }
        delete row.error;
        console.log(`  ✓ ${row.videoId} @${row.handle} · ${row.frames.length} frames${row.ocr ? ` · OCR ${ocrText(row).length} chars` : ''} · ${row.meta.caption.slice(0, 70).replace(/\n/g, ' ')}`);
      } catch (e) {
        if (e instanceof NetworkDown) throw e;
        row.error = (e as Error).message.split('\n')[0]!.slice(0, 200);
        // A drop in the link is not the video's fault; a block, a removal or
        // "no video formats" is, and retrying those forever wasted every run.
        if (!isNetworkMiss(row.error)) row.attempts = (row.attempts ?? 0) + 1;
        if ((row.attempts ?? 0) >= MAX_FETCH_ATTEMPTS) Object.assign(row, { state: 'failed' });
        console.warn(`  ! ${row.videoId}: ${row.error}${row.state === 'failed' ? ` — given up after ${MAX_FETCH_ATTEMPTS} tries` : ''}`);
      } finally {
        // A fetched video is kept for its home's page (Abdout, 2026-11-15: the videos fetched daily are what
        // mkan web shows): `tt:web` finds it where fetchSource looks, so it is never downloaded twice.
        if (existsSync(mp4) && !row.error && row.frames?.length) {
          mkdirSync(WEB_SRC, { recursive: true });
          renameSync(mp4, join(WEB_SRC, `${row.videoId}.mp4`));
        } else rmSync(mp4, { force: true });
      }
      await sleep(DELAY_MS / 2);
    }
    const texts = transcribe([...wavFor.values()]);
    for (const row of batch) {
      const wav = wavFor.get(row.videoId);
      if (!wav) continue;
      row.transcript = texts[wav] ?? '';
      row.state = 'fetched';
      runStats.fetched++;
      rmSync(wav, { force: true });
    }
    saveVideos(videos);
  }
  console.log(`fetch: done.`);
}

// ── read ─────────────────────────────────────────────────────────────────────
/** Up to n evenly spaced frames, keeping each one's place in the video (its 1-based label). */
function pickFrames(frames: string[], n: number): { label: number; path: string }[] {
  const all = frames.map((path, i) => ({ label: i + 1, path })).filter((f) => existsSync(f.path));
  if (all.length <= n) return all;
  return Array.from({ length: n }, (_, k) => all[Math.round((k * (all.length - 1)) / (n - 1))]!);
}

/** Set once the vision model's daily quota is spent: caption-rich posts still get read. */
let visionSpent = false;
/** Images sent for the current video — the gap after it is sized to them. */
let lastImages = 0;
class NeedsVision extends Error {}

async function readOne(row: VideoRow, attempt = 0, extra = ''): Promise<TikTokRead> {
  const dir = join(FRAMES, row.videoId);
  const base = {
    handle: row.handle,
    channel: row.meta?.channel ?? null,
    caption: row.meta?.caption ?? '',
    // Whisper over music is mostly noise, and the Groq tier counts every token.
    transcript: (row.transcript ?? '').slice(0, READER === 'groq' ? 600 : 4000),
    uploadedAt: row.meta?.timestamp ? new Date(row.meta.timestamp * 1000).toISOString().slice(0, 10) : null,
    ocr: ocrText(row) || undefined,
  };
  let text: string;
  if ((READER === 'groq' || READER === 'anthropic') && attempt === 0 && !extra && captionCarriesFacts(adText(row)) && row.textMissVersion !== TIKTOK_PROMPT_VERSION) {
    // Text first: when the caption or the frames' OCR already says price and
    // rooms, the images add little, and the vision model's 200k tokens a day
    // go much further on the ads that only show their facts. On the Claude
    // reader too: this read is Groq's free tier, so a settled caption costs
    // nothing instead of six paid frames (the bulk of /monetize model spend).
    const prompt = buildTikTokPrompt({ ...base, transcript: base.transcript.slice(0, 600), frames: [], framesMode: 'attached' });
    try {
      // gpt-oss reasons first: low effort and room for the v5 JSON, or the answer never arrives.
      const read = parseTikTokRead(await runGroq({ prompt, model: GROQ_TEXT_MODEL, maxTokens: 3000, reasoningEffort: 'low' }));
      // Nobody looked at the frames: the house is in the ones with the least
      // text on them (intros and outros carry the price card).
      if (read.priceRwf != null && read.bedrooms != null && read.confidence >= 0.6) {
        runStats.textReads++;
        const frames = propertyFramesByOcr(row.ocr, (row.frames ?? []).length);
        return { ...read, propertyFrames: frames.length ? frames : row.photoMode ? [1, 2, 3] : [3, 4, 5, 6] };
      }
      // Remember the miss: 66 backlog rows paid for this same text read every run.
      row.textMissVersion = TIKTOK_PROMPT_VERSION;
    } catch (e) {
      // On the Claude reader a Groq limit just means: read the frames on Claude.
      if (e instanceof GroqLimit && READER === 'groq') throw e;
      // Say why: this failed silently for every text read until 2026-10-25.
      console.warn(`    text read failed (${(e as Error).message.slice(0, 80)}) — reading the frames`);
    }
  }
  if (READER === 'anthropic') {
    const picked = pickFrames(row.frames ?? [], API_FRAMES);
    const prompt = buildTikTokPrompt({ ...base, frames: picked.map((f, i) => `image ${i + 1} = frame ${f.label}`), framesMode: 'attached' });
    text = await runAnthropic({ prompt: prompt + extra, images: picked.map((f) => f.path) });
    try {
      return parseTikTokRead(text);
    } catch (e) {
      if (attempt >= 1) throw e;
      return readOne(row, 1, `\n\nYour previous answer was rejected: ${(e as Error).message.slice(0, 300)}. Return ONLY the JSON object.`);
    }
  }
  if (READER === 'groq' && visionSpent) throw new NeedsVision('vision quota spent for today');
  if (READER === 'groq') {
    // One strip of three first (half the tokens); the second only when the
    // first left both the price and the rooms unread.
    const strips1 = attempt === 0 && !extra && !row.photoMode;
    const picked = pickFrames(row.frames ?? [], strips1 ? PER_IMAGE : GROQ_FRAMES);
    const strips = Array.from({ length: Math.ceil(picked.length / PER_IMAGE) }, (_, i) => picked.slice(i * PER_IMAGE, (i + 1) * PER_IMAGE));
    mkdirSync(TMP, { recursive: true });
    const images = strips.map((strip, i) => {
      if (strip.length === 1) return strip[0]!.path;
      const out = join(TMP, `${row.videoId}-strip${i + 1}.jpg`);
      const inputs = strip.flatMap((f) => ['-i', f.path]);
      const scaled = strip.map((_, k) => `[${k}:v]scale=360:-2[f${k}]`).join(';');
      const stack = `${strip.map((_, k) => `[f${k}]`).join('')}hstack=inputs=${strip.length}`;
      execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...inputs, '-filter_complex', `${scaled};${stack}`, '-q:v', '3', out]);
      return out;
    });
    const side = ['left', 'middle', 'right'];
    const labels = strips.map((strip, i) =>
      `image ${i + 1} = ${strip.map((f, k) => `frame ${f.label}${strip.length > 1 ? ` (${strip.length === 2 ? ['left', 'right'][k] : side[k]})` : ''}`).join(' + ')}`,
    );
    const prompt = buildTikTokPrompt({ ...base, frames: labels, framesMode: 'attached' });
    try {
      text = await runGroq({ prompt: prompt + extra, images });
    } finally {
      for (const img of images) if (img.startsWith(TMP)) rmSync(img, { force: true });
    }
    lastImages += images.length;
    if (strips1 && (row.frames ?? []).length > PER_IMAGE) {
      try {
        const first = parseTikTokRead(text);
        if (first.priceRwf != null || first.bedrooms != null || !first.isRental) {
          runStats.oneStrip++;
          return first;
        }
      } catch {
        /* a bad shape gets the full read */
      }
      runStats.twoStrips++;
      await sleep(GROQ_GAP_PER_IMAGE_MS * images.length);
      return readOne(row, 1, '');
    }
  } else {
    const frames = (row.frames ?? []).map((f) => basename(f));
    const prompt = buildTikTokPrompt({ ...base, frames, framesMode: 'files' });
    text = runClaude({ prompt: prompt + extra, model: READER_MODEL, allowTools: frames.length ? ['Read'] : [], cwd: existsSync(dir) ? dir : undefined, timeoutMs: 240_000 });
  }
  try {
    return parseTikTokRead(text);
  } catch (e) {
    if (attempt >= 1) throw e;
    return readOne(row, 1, `\n\nYour previous answer was rejected: ${(e as Error).message.slice(0, 300)}. Return ONLY the JSON object.`);
  }
}

async function readStage(): Promise<void> {
  const videos = loadVideos();
  const seeds = loadSeeds();
  // A home posted four months ago has been let; reading it spends the quota on nothing.
  let stale = 0;
  for (const v of Object.values(videos)) {
    if (v.state !== 'fetched' || !tooOld(v.meta?.timestamp)) continue;
    Object.assign(v, { state: 'skipped', skipReason: `older than ${MAX_AGE_DAYS} days` });
    rmSync(join(FRAMES, v.videoId), { recursive: true, force: true });
    stale++;
  }
  // Rows fetched before the OCR stage existed (or whose OCR failed) get it now:
  // it decides the read order and whether a text read is enough.
  let ocred = 0;
  for (const v of Object.values(videos)) {
    if (v.state !== 'fetched' || v.ocr || !(v.frames ?? []).some((f) => existsSync(f))) continue;
    const ocr = ocrFrames((v.frames ?? []).filter((f) => existsSync(f)));
    if (ocr) {
      v.ocr = ocr;
      ocred++;
    }
  }
  if (stale || ocred) saveVideos(videos);
  if (ocred) console.log(`read: OCR'd ${ocred} queued video(s) fetched before the OCR stage`);
  const queue = Object.values(videos)
    .filter((v) => v.state === 'fetched')
    .map((v) => ({ v, p: readPriority(v, isSeed(seeds, v.handle)) }))
    .sort((a, b) => byPriority(a.p, b.p))
    .map(({ v }) => v)
    .slice(0, READ_LIMIT === Infinity ? undefined : READ_LIMIT);
  const model = READER === 'groq' ? GROQ_VISION_MODEL : READER === 'anthropic' ? ANTHROPIC_VISION_MODEL : READER_MODEL;
  console.log(`\nread: ${queue.length} video(s), phone + price first · reader ${TIKTOK_PROMPT_VERSION}/${READER}:${model}${stale ? ` · ${stale} older than ${MAX_AGE_DAYS}d skipped unread` : ''}`);
  for (const row of queue) {
    const started = Date.now();
    lastImages = 0;
    await waitForNetwork(READER === 'groq' ? 'api.groq.com' : 'api.anthropic.com');
    try {
      const read = await readOne(row);
      row.read = read;
      row.readVersion = `${TIKTOK_PROMPT_VERSION}/${READER}`;
      const skip = skipReasonFor(read, { caption: adText(row) });
      Object.assign(row, skip ? { state: 'skipped', skipReason: skip } : { state: 'read' });
      // A skipped video's frames are never uploaded; keep the disk for the ones that are.
      if (skip) rmSync(join(FRAMES, row.videoId), { recursive: true, force: true });
      delete row.error;
      runStats.read++;
      console.log(
        `  ${skip ? '·' : '✓'} ${row.videoId} @${row.handle} · ${((Date.now() - started) / 1000).toFixed(0)}s · ${skip ?? `${read.bedrooms ?? '?'}bd ${read.propertyType ?? '?'} ${read.priceRwf ?? '?'} RWF/${read.period}${read.units.length > 1 ? ` (${read.units.length} units)` : ''} · ${read.neighbourhood ?? read.district ?? '?'} · ${read.phones.length} phone(s) · conf ${read.confidence}`}`,
      );
    } catch (e) {
      const msg = (e as Error).message;
      if (e instanceof AnthropicCap) {
        // The month's slice of the credits is spent: Groq's free tier reads the rest.
        console.warn(`  ■ ${msg.slice(0, 200)} — reading on Groq from here`);
        runStats.readStopped = msg.slice(0, 200);
        READER = 'groq';
        continue;
      }
      if (e instanceof NeedsVision) {
        runStats.readLeft++;
        continue; // stays fetched; tomorrow's quota reads it
      }
      if (e instanceof GroqLimit && msg.includes(GROQ_VISION_MODEL) && !visionSpent) {
        visionSpent = true;
        runStats.readStopped = `vision quota spent — caption-only reads continue (${msg.slice(0, 200)})`;
        console.warn(`  ■ vision quota spent — reading caption-rich posts only from here`);
        continue;
      }
      // A spent limit fails every video behind it the same way — the 10-16 run
      // logged 40 identical "weekly limit" errors. Stop once; the ledger resumes.
      if (e instanceof GroqLimit || /hit your .*limit|usage limit|rate limit/i.test(msg)) {
        runStats.readStopped = msg.slice(0, 400);
        console.warn(`  ■ reader limit reached — stopping the read stage (${msg.slice(0, 400)})`);
        saveVideos(videos);
        break;
      }
      row.error = msg.slice(0, 200);
      console.warn(`  ! ${row.videoId}: ${row.error}`);
    }
    saveVideos(videos);
    if (READER === 'groq') await sleep(GROQ_GAP_PER_IMAGE_MS * Math.max(1, lastImages)); // stay under the tier's minute
  }
  saveVideos(videos);
  // Capacity is what the reader can take before a quota stops it. A run that
  // simply ran out of queue says nothing about that — recording it shrank the
  // next fetch (29 → 7 → a 12-video fetch on 2026-10-25 with 229 waiting).
  const prevReads = readJson<{ reads?: number }>(CAPACITY, {}).reads ?? 0;
  const limited = visionSpent || !!runStats.readStopped || queue.length >= (READ_LIMIT === Infinity ? Number.MAX_SAFE_INTEGER : READ_LIMIT);
  writeJson(CAPACITY, { reads: limited ? runStats.read : Math.max(prevReads, runStats.read), reader: READER, at: now() });
  if (READER === 'anthropic' || runStats.readStopped.startsWith('anthropic')) {
    const s = monthSpend();
    console.log(`read: API spend ${s.month} $${s.usd.toFixed(3)} of $${MONTHLY_CAP_USD} (${s.calls} calls)`);
  }
  if (runStats.textReads) console.log(`read: ${runStats.textReads} answered from the caption + on-screen text alone (no images)`);
  if (runStats.oneStrip || runStats.twoStrips) console.log(`read: ${runStats.oneStrip} answered from one strip, ${runStats.twoStrips} needed two`);
  if (runStats.readLeft) console.log(`read: ${runStats.readLeft} video(s) wait for tomorrow's vision quota`);
}

// ── upsert ───────────────────────────────────────────────────────────────────
type Row = Record<string, unknown>;
const clean = <T extends Record<string, unknown>>(o: T): Partial<T> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0))) as Partial<T>;
const createdId = (res: unknown): string => {
  const d = (res as { data?: Row })?.data ?? (res as Row);
  const rec = (d as Row)?.createHome ?? (d as Row)?.createHost ?? (d as Row)?.createNote ?? (d as Row)?.createOpportunity ?? (d as Row)?.createTiktokPost ?? d;
  return String((rec as Row)?.id ?? '');
};

async function uploadFrames(row: VideoRow, paths: string[]): Promise<string[]> {
  const s3 = await import('@/lib/s3');
  if (!s3.isS3Configured()) throw new Error('S3 is not configured (AWS_* in .env) — frames cannot be stored');
  const ns = process.env.NEXT_PUBLIC_CDN_NAMESPACE?.trim() || 'mkan';
  const urls: string[] = [];
  for (const [i, p] of paths.entries()) {
    const url = await s3.putObject({
      key: `${ns}/uploads/tiktok/${row.videoId}/${i + 1}.jpg`,
      body: readFileSync(p),
      contentType: 'image/jpeg',
      cacheControl: 'public, max-age=31536000, immutable',
    });
    if (url) urls.push(url);
  }
  return urls;
}

async function upsert(): Promise<{ homes: number; hosts: number }> {
  const videos = loadVideos();
  const queue = Object.values(videos).filter((v) => v.state === 'read' && v.read).slice(0, LIMIT === Infinity ? undefined : LIMIT);
  console.log(`\nupsert: ${queue.length} read video(s) → Twenty ${APPLY ? '(APPLY)' : '(dry run — pass --apply to write)'}`);
  if (!queue.length) return { homes: 0, hosts: 0 };

  const client = twentyClient();
  const [hosts, homes] = await Promise.all([client.all('hosts'), client.all('homes')]);
  const homeBySource = new Map(homes.filter((h) => h.sourceId).map((h) => [String(h.sourceId), h]));
  const hostByHandle = new Map(hosts.filter((h) => h.tiktokHandle).map((h) => [String(h.tiktokHandle).toLowerCase(), h]));
  const hostByPhone = new Map<string, Row>();
  for (const h of hosts) for (const n of [...phonesFromTwenty(h.phone as never, 'RW'), ...phonesFromTwenty(h.whatsapp as never, 'RW')]) {
    if (n.startsWith('+250')) hostByPhone.set(n, h);
  }
  // Facts already on the board, across every broker (dupKey has no handle) →
  // the home that holds them, so a re-post joins it instead of becoming a copy.
  const homeByFacts = new Map<string, string>();
  for (const v of Object.values(videos)) {
    if (v.state !== 'upserted' || !v.read || v.mergedInto) continue;
    for (const u of unitReads(v.videoId, v.read)) {
      const key = dupKey(v.handle, u.read);
      const home = homeBySource.get(u.sourceId);
      if (key && home && !homeByFacts.has(key)) homeByFacts.set(key, String(home.id));
    }
  }
  // A broker writes the number on one video and not the next (@ibrahouserent:
  // 21 homes, no phone): every number any of the handle's posts showed.
  const phonesByHandle = new Map<string, string[]>();
  for (const v of Object.values(videos)) {
    const found = [...(v.read ? phonesFor(v.read, '') : []), ...rwandaPhonesInText(`${adText(v)} ${v.transcript ?? ''}`)];
    if (!found.length) continue;
    const list = phonesByHandle.get(v.handle) ?? [];
    for (const p of found) if (!list.includes(p)) list.push(p);
    phonesByHandle.set(v.handle, list);
  }

  // The broker behind each handle — name, contact person and language — from
  // every post of theirs in the ledger, not just today's.
  const postsByHandle = new Map<string, VideoRow[]>();
  for (const v of Object.values(videos)) if (v.read || v.ocr?.length) postsByHandle.set(v.handle, [...(postsByHandle.get(v.handle) ?? []), v]);
  const profileFor = (handle: string) => brokerProfile(postsByHandle.get(handle) ?? []);

  let newHomes = 0;
  let newHosts = 0;
  for (const row of queue) {
    const read = row.read!;
    // Reads made under older, looser rules wait here too: hold them to today's.
    const late = skipReasonFor(read, { caption: adText(row) });
    if (late) {
      console.log(`  · ${row.videoId} @${row.handle} — ${late}`);
      if (APPLY) {
        Object.assign(row, { state: 'skipped', skipReason: late });
        delete row.error;
        rmSync(join(FRAMES, row.videoId), { recursive: true, force: true });
      }
      continue;
    }
    const units = unitReads(row.videoId, read);
    const existing = homeBySource.get(units[0]!.sourceId);
    if (existing && units.every((u) => homeBySource.has(u.sourceId))) {
      Object.assign(row, { state: 'upserted', homeId: String(existing.id), hostId: existing.hostId ? String(existing.hostId) : undefined });
      delete row.error;
      console.log(`  = ${row.videoId} already in Twenty (${existing.id})`);
      continue;
    }
    // The handle can carry the number ("muranga.pierre0788371624"); the
    // voice-over often says it; the broker's other posts may have shown it.
    const phones = phonesFor(read, `${adText(row)} ${row.handle} ${row.transcript ?? ''}`);
    for (const p of phonesByHandle.get(row.handle) ?? []) if (!phones.includes(p)) phones.push(p);
    let host = (phones[0] && hostByPhone.get(phones[0])) || hostByHandle.get(row.handle.toLowerCase()) || null;
    if (!phones.length && host) phones.push(...phonesFromTwenty(host.phone as never, 'RW').filter((n) => n.startsWith('+250')));
    const phone = phones[0] ?? null;
    // A row re-judged by requeue (old "outside Kigali" skips) lost its frames
    // when it was skipped: fetch it again rather than fail on a missing file.
    if (!row.frameUrls?.length && (row.frames ?? []).length && !(row.frames ?? []).some((f) => existsSync(f))) {
      console.log(`  ↺ ${row.videoId} @${row.handle} — frames gone, back to fetch`);
      if (APPLY) {
        Object.assign(row, { state: 'discovered' });
        delete row.frames;
        delete row.ocr;
        delete row.error;
      }
      continue;
    }
    const framePaths = propertyFramePaths(row.frames ?? [], read.propertyFrames, 6, row.ocr).filter((f) => existsSync(f));
    const profile = profileFor(row.handle);
    const hBody = clean({ ...hostBody(row, read, phone, profile), phone: twentyPhones(phone, phones.slice(1)) });
    const promptVersion = row.readVersion ?? TIKTOK_PROMPT_VERSION;

    if (!APPLY) {
      for (const u of units) {
        if (homeBySource.has(u.sourceId)) continue;
        const key = dupKey(row.handle, u.read);
        const same = key ? homeByFacts.get(key) : undefined;
        if (same) {
          console.log(`  ≡ ${u.sourceId} @${row.handle} — same facts as home ${same}; would join it, not create a copy`);
          continue;
        }
        const body = clean(homeBody(row, u.read, { frameUrls: framePaths.map((p) => `s3://…/${basename(p)}`), phone, hostName: String(hBody.name), promptVersion, duplicate: false, sourceId: u.sourceId }));
        console.log(`  + ${u.sourceId} → home "${body.title}" ${body.zone ?? '(no zone)'} · host ${host ? `existing ${host.id}` : `new @${row.handle}`} ${phone ?? '(no phone)'} · ${framePaths.length} photo(s)${body.qualificationStatus ? ` · ${body.qualificationStatus}` : ''}`);
        if (newHomes === 0) console.log(`    sample home body: ${JSON.stringify(body).slice(0, 900)}`);
        newHomes++;
        if (key) homeByFacts.set(key, `(planned ${u.sourceId})`);
      }
      if (!host) {
        newHosts++;
        const planned = { id: `(new @${row.handle})`, ...hBody };
        hostByHandle.set(row.handle.toLowerCase(), planned);
        if (phone) hostByPhone.set(phone, planned);
      }
      continue;
    }

    try {
      if (!host) {
        const created = createdId(await client.rest('POST', 'hosts', hBody));
        host = { id: created, ...hBody };
        hostByHandle.set(row.handle.toLowerCase(), host);
        if (phone) hostByPhone.set(phone, host);
        newHosts++;
        try {
          await client.rest('POST', 'opportunities', clean({ name: `Onboard ${hBody.name} — TikTok`, onboardingStage: 'SCRAPED', homesCount: units.length, hostId: created }));
        } catch (e) {
          console.warn(`  ! opportunity for @${row.handle}: ${(e as Error).message.slice(0, 120)}`);
        }
      } else {
        // A host first seen without a number gets one the moment a video shows it;
        // a broker's second handle is kept in the notes rather than lost.
        const patch: Row = {};
        const known = phonesFromTwenty(host.phone as never, 'RW');
        if (!host.tiktokHandle) patch.tiktokHandle = row.handle;
        Object.assign(patch, hostProfilePatch(host, row, profile));
        if (!known.length && phone) patch.phone = twentyPhones(phone, phones.slice(1));
        else if (phones.some((p) => !known.includes(p))) patch.phone = twentyPhones(known[0]!, [...known.slice(1), ...phones.filter((p) => !known.includes(p))]);
        if (Object.keys(patch).length) {
          await client.rest('PATCH', `hosts/${host.id}`, patch);
          Object.assign(host, patch);
          console.log(`    host ${host.id}: ${Object.keys(patch).join(', ')} updated`);
        }
      }
      const frameUrls = row.frameUrls?.length ? row.frameUrls : await uploadFrames(row, framePaths);
      row.frameUrls = frameUrls;
      const homeIds: string[] = [];
      let noted = false;
      for (const u of units) {
        const already = homeBySource.get(u.sourceId);
        if (already) {
          homeIds.push(String(already.id));
          continue;
        }
        const key = dupKey(row.handle, u.read);
        const same = key ? homeByFacts.get(key) : undefined;
        let homeId: string;
        if (same) {
          // A re-post of a home already on the board (Kagarama: four copies of
          // one $1200 house). The video joins it as a note; no second home.
          homeId = same;
          row.mergedInto = same;
          runStats.merged++;
          console.log(`  ≡ ${u.sourceId} @${row.handle} — same facts as home ${same}; joined it`);
        } else {
          const body = clean({ ...homeBody(row, u.read, { frameUrls, phone, hostName: String(hBody.name), promptVersion, duplicate: false, sourceId: u.sourceId }), hostId: String(host.id) });
          homeId = createdId(await client.rest('POST', 'homes', body));
          homeBySource.set(u.sourceId, { id: homeId });
          if (key) homeByFacts.set(key, homeId);
          newHomes++;
          console.log(`  + ${u.sourceId} → home ${homeId} "${body.title}" · host ${host.id} ${phone ?? '(no phone)'} · ${frameUrls.length} photo(s)${body.qualificationStatus ? ` · ${body.qualificationStatus}` : ''}`);
        }
        homeIds.push(homeId);
        if (noted && !same) continue; // one note per video, on its first home
        noted = true;
        const markdown = [
          same ? `**Also posted by** @${row.handle} — the same home (same rooms, price and place).` : '',
          `**TikTok** ${row.url}`,
          `**Poster** @${row.handle}${row.meta?.channel ? ` (${row.meta.channel})` : ''} · ${row.meta?.views ?? '?'} views · posted ${row.meta?.timestamp ? new Date(row.meta.timestamp * 1000).toISOString().slice(0, 10) : '?'}`,
          phones.length > 1 ? `**All phones** ${phones.join(', ')}` : '',
          units.length > 1 ? `**Units** ${units.length} homes from this post: ${units.map((x) => x.sourceId).join(', ')}` : '',
          `**Caption**\n\n${row.meta?.caption ?? ''}`,
          row.transcript ? `**Transcript (Whisper, auto)**\n\n${row.transcript}` : '',
          `**Reader ${row.readVersion}**\n\n\`\`\`json\n${JSON.stringify(read, null, 2)}\n\`\`\``,
        ].filter(Boolean).join('\n\n');
        try {
          const noteId = createdId(await client.rest('POST', 'notes', { title: `TikTok ${row.videoId}${same ? ` (re-post by @${row.handle})` : ''}`, bodyV2: { markdown } }));
          if (noteId) await client.rest('POST', 'noteTargets', { noteId, targetHomeId: homeId });
        } catch (e) {
          console.warn(`  ! note for ${row.videoId}: ${(e as Error).message.slice(0, 120)}`);
        }
      }
      Object.assign(row, { state: 'upserted', homeId: homeIds[0], hostId: String(host.id) });
      delete row.error;
      // The S3 copies are the record now; the local frames were 124 MB and growing.
      if (frameUrls.length) rmSync(join(FRAMES, row.videoId), { recursive: true, force: true });
    } catch (e) {
      row.error = (e as Error).message.slice(0, 200);
      console.warn(`  ! ${row.videoId}: ${row.error}`);
    }
    saveVideos(videos);
  }
  if (APPLY) saveVideos(videos);
  console.log(`upsert: ${APPLY ? '' : 'would create '}${newHomes} home(s), ${newHosts} new host(s).`);
  return { homes: newHomes, hosts: newHosts };
}

// ── posts ────────────────────────────────────────────────────────────────────
/**
 * The ad itself, one Twenty `tiktokPost` per video: broker, publish date,
 * caption, on-screen text, speech — linked to its home and host. Written
 * only when something changed since the last write (a hash on the row).
 */
async function syncPosts(): Promise<{ created: number; updated: number }> {
  const videos = loadVideos();
  const rows = Object.values(videos).filter(wantsPost);
  const client = twentyClient();
  const byVideo = new Map((await client.all('tiktokPosts')).map((p) => [String(p.videoId), String(p.id)]));
  let created = 0;
  let updated = 0;
  let unchanged = 0;
  for (const row of rows) {
    const body = clean(postBody(row));
    const hash = createHash('sha1').update(JSON.stringify(body)).digest('hex').slice(0, 16);
    const id = row.postId ?? byVideo.get(row.videoId);
    if (id && row.postHash === hash) {
      unchanged++;
      continue;
    }
    if (!APPLY) {
      if (created + updated < 3) console.log(`  ${id ? '~' : '+'} ${row.videoId} ${JSON.stringify(body).slice(0, 400)}`);
      id ? updated++ : created++;
      continue;
    }
    try {
      if (id) {
        await client.rest('PATCH', `tiktokPosts/${id}`, body);
        updated++;
      } else {
        row.postId = createdId(await client.rest('POST', 'tiktokPosts', body));
        created++;
      }
      row.postId ??= id;
      row.postHash = hash;
    } catch (e) {
      console.warn(`  ! post ${row.videoId}: ${(e as Error).message.slice(0, 160)}`);
    }
    if ((created + updated) % 25 === 0) saveVideos(videos);
  }
  saveVideos(videos);
  console.log(`\nposts: ${APPLY ? '' : 'would write '}${created} new, ${updated} updated TikTok post(s); ${unchanged} unchanged${APPLY ? '' : ' (dry run — pass --apply)'}`);
  return { created, updated };
}

// ── settle ───────────────────────────────────────────────────────────────────
const SETTLE_LOG = join(process.cwd(), 'scripts/crm/.data/settle-tiktok-dupes.jsonl');

/**
 * The SUSPECTED homes upsert flagged before it learned to join re-posts
 * (hygiene: 9 → 13 → 17 nobody resolved). Each group of same-facts TikTok
 * homes keeps its first home; the rest become DUPLICATE of it. Marks, never
 * deletes; every change is logged with what it replaced.
 */
async function settle(): Promise<void> {
  const videos = loadVideos();
  const client = twentyClient();
  const homes = (await client.all('homes')).filter((h) => h.source === 'TIKTOK' && h.homeStatus !== 'DUPLICATE');
  const bySource = new Map(homes.map((h) => [String(h.sourceId), h]));
  // --own: homes read from our own page's posts (@mkan.rw promoted as a seed 11-02) are our own
  // leads coming back — every one is a copy, whatever its facts.
  if (flag('own')) {
    const seeds = loadSeeds();
    let n = 0;
    for (const v of Object.values(videos)) {
      if (!v.read || !isOwnAccount(v.handle, seeds[v.handle]?.channelId)) continue;
      for (const u of unitReads(v.videoId, v.read)) {
        const home = bySource.get(u.sourceId);
        if (!home) continue;
        n++;
        console.log(`  ${APPLY ? '✓' : '·'} ${u.sourceId} "${home.title ?? ''}" → DUPLICATE (our own page @${v.handle})`);
        if (!APPLY) continue;
        await client.rest('PATCH', `homes/${home.id}`, { homeStatus: 'DUPLICATE', duplicateCheck: 'CONFIRMED' });
        appendFileSync(SETTLE_LOG, `${JSON.stringify({ at: now(), id: home.id, key: 'own-page', handle: v.handle, was: { homeStatus: home.homeStatus, duplicateCheck: home.duplicateCheck, mkanListingId: home.mkanListingId ?? null } })}\n`);
      }
    }
    console.log(`settle --own: ${n} home(s) from our own page ${APPLY ? 'marked DUPLICATE' : 'would be marked DUPLICATE (dry run — pass --apply)'}`);
    return;
  }
  const groups = new Map<string, { home: Row; at: string }[]>();
  for (const v of Object.values(videos)) {
    if (!v.read) continue;
    for (const u of unitReads(v.videoId, v.read)) {
      const home = bySource.get(u.sourceId);
      const key = dupKey(v.handle, u.read);
      if (!home || !key) continue;
      groups.set(key, [...(groups.get(key) ?? []), { home, at: String(home.createdAt ?? home.scrapedAt ?? '') }]);
    }
  }
  let n = 0;
  for (const [key, list] of groups) {
    if (list.length < 2 || !list.some((x) => x.home.duplicateCheck === 'SUSPECTED')) continue;
    const [keep, ...copies] = list.sort((a, b) => a.at.localeCompare(b.at));
    for (const c of copies) {
      n++;
      console.log(`  ${APPLY ? '✓' : '·'} ${c.home.sourceId} → DUPLICATE of ${keep!.home.sourceId} (${key})`);
      if (!APPLY) continue;
      await client.rest('PATCH', `homes/${c.home.id}`, { homeStatus: 'DUPLICATE', duplicateCheck: 'CONFIRMED', duplicateOfId: String(keep!.home.id) });
      appendFileSync(SETTLE_LOG, `${JSON.stringify({ at: now(), id: c.home.id, keep: keep!.home.id, key, was: { homeStatus: c.home.homeStatus, duplicateCheck: c.home.duplicateCheck } })}\n`);
    }
    if (APPLY && keep!.home.duplicateCheck === 'SUSPECTED') await client.rest('PATCH', `homes/${keep!.home.id}`, { duplicateCheck: 'CONFIRMED' });
  }
  console.log(`settle: ${n} copy home(s) ${APPLY ? 'marked DUPLICATE' : 'would be marked DUPLICATE (dry run — pass --apply)'}`);
}

// ── status / seeds / notify ──────────────────────────────────────────────────
function status(): void {
  const videos = Object.values(loadVideos());
  const by = (k: (v: VideoRow) => string) => videos.reduce<Record<string, number>>((a, v) => ((a[k(v)] = (a[k(v)] ?? 0) + 1), a), {});
  console.log(`\nTikTok ledger — ${videos.length} video(s)`);
  for (const [s, n] of Object.entries(by((v) => v.state))) console.log(`  ${s.padEnd(11)} ${n}`);
  const skips = by((v) => (v.state === 'skipped' ? (v.skipReason ?? '?').replace(/:.*/, '') : ''));
  delete skips[''];
  if (Object.keys(skips).length) {
    console.log('skipped because:');
    for (const [r, n] of Object.entries(skips).sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)}  ${r}`);
  }
  const errs = videos.filter((v) => v.error && (v.state === 'discovered' || v.state === 'fetched' || v.state === 'read')).length;
  if (errs) console.log(`with errors (retried next run): ${errs}`);
  const seeds = Object.entries(loadSeeds());
  const count = (st: SeedRow['status']) => seeds.filter(([, s]) => s.status === st).length;
  console.log(`seeds: ${count('active')} active · ${count('paused')} paused · ${count('proposed')} proposed · ${count('ignored')} ignored`);
}

/**
 * Read each proposed account's latest captions and settle it: a seed when they
 * are mostly Kigali rentals, ignored when they plainly aren't. `limit` per run
 * keeps yt-dlp polite; an account is looked at again after two weeks.
 */
function vetSeeds(limit: number, apply: boolean): { promoted: string[]; ignored: string[] } {
  const seeds = loadSeeds();
  const videos = loadVideos();
  const due = Object.entries(seeds)
    // Re-read every 3 days (14 until 11-01): a new broker's account fills up fast.
    .filter(([h, s]) => s.status === 'proposed' && !isOwnAccount(h, s.channelId) && (!s.vettedAt || Date.now() - Date.parse(s.vettedAt) >= 3 * 86_400_000))
    .sort((a, b) => (b[1].hits ?? 0) - (a[1].hits ?? 0))
    .slice(0, limit);
  const out = { promoted: [] as string[], ignored: [] as string[] };
  if (due.length) console.log(`\nvet: ${due.length} proposed account(s)`);
  for (const [handle, seed] of due) {
    try {
      const json = listSeed(handle, seed, videos) as { entries?: { title?: string; description?: string }[] };
      const captions = (json.entries ?? []).map((e) => e.description || e.title || '').filter(Boolean);
      const v = vetVerdict(captions);
      const note = `${v.rental}/${v.total} rental${v.rwanda ? '' : ', no Rwanda signal'}`;
      console.log(`  ${v.verdict === 'promote' ? '↑' : v.verdict === 'ignore' ? '×' : '·'} @${handle.padEnd(28)} ${note}`);
      if (apply) {
        Object.assign(seed, { vettedAt: now(), vet: note });
        if (v.verdict === 'promote') seed.status = 'active';
        if (v.verdict === 'ignore') seed.status = 'ignored';
      }
      if (v.verdict === 'promote') out.promoted.push(handle);
      if (v.verdict === 'ignore') out.ignored.push(handle);
    } catch (e) {
      console.warn(`  ! @${handle}: ${(e as Error).message.slice(0, 100)}`);
      if (apply) Object.assign(seed, { vettedAt: now(), vet: 'could not list' });
    }
  }
  if (apply) saveSeeds(seeds);
  else if (due.length) console.log('DRY RUN — pass --apply to promote / ignore.');
  return out;
}

function seedsCmd(): void {
  const seeds = loadSeeds();
  const list = (s: string) => s.split(',').map((h) => h.trim().replace(/^@/, '').toLowerCase()).filter(Boolean);
  for (const h of list(argv('add'))) seeds[h] = { ...(seeds[h] ?? { from: 'manual', addedAt: now() }), status: 'active' };
  for (const h of list(argv('promote'))) if (seeds[h]) seeds[h].status = 'active';
  for (const h of list(argv('ignore'))) seeds[h] = { ...(seeds[h] ?? { from: 'manual', addedAt: now() }), status: 'ignored' };
  if (argv('add') || argv('promote') || argv('ignore')) saveSeeds(seeds);
  if (flag('vet')) vetSeeds(Number(argv('limit', '100')), APPLY);
  printSeeds();
}

function printSeeds(): void {
  const seeds = loadSeeds();
  const videos = Object.values(loadVideos());
  const kept = (h: string) => videos.filter((v) => v.handle === h && v.state === 'upserted').length;
  console.log('\nhandle'.padEnd(36) + 'status    from     hits  homes');
  for (const [h, s] of Object.entries(seeds).sort((a, b) => (b[1].hits ?? 0) - (a[1].hits ?? 0)))
    console.log(`@${h}`.padEnd(35) + ` ${s.status.padEnd(9)} ${s.from.padEnd(8)} ${String(s.hits ?? '').padStart(4)}  ${kept(h)}`);
}

/** One #mkan line a day, quiet when nothing happened and loud when something broke. */
function runSummary(r: { homes: number; hosts: number }): string {
  const videos = Object.values(loadVideos());
  const backlog = (st: VideoRow['state']) => videos.filter((v) => v.state === st).length;
  const lines = [
    `*TikTok lane* — ${r.homes} new Kigali home(s) at VETTING, ${r.hosts} new broker(s), ${runStats.mirroredNew} new lead(s) in /find${runStats.mirroredChanged ? ` (${runStats.mirroredChanged} updated)` : ''}${runStats.merged ? ` · ${runStats.merged} re-post(s) joined an existing home` : ''}${runStats.posts ? ` · ${runStats.posts} TikTok post(s) recorded` : ''} · <https://mkan.databayt.org/objects/homes|board>`,
    `found ${runStats.discovered}${runStats.requeued ? ` (+${runStats.requeued} requeued)` : ''} · fetched ${runStats.fetched} · read ${runStats.read} · waiting: ${backlog('discovered')} to fetch, ${backlog('fetched')} to read`,
  ];
  if (runStats.seedsPaused.length) lines.push(`⏸ paused after ${SEED_PAUSE_STREAK} failed listings: ${runStats.seedsPaused.map((h) => `@${h}`).join(', ')}`);
  if (runStats.seedsPromoted.length) lines.push(`↑ promoted to seed: ${runStats.seedsPromoted.map((h) => `@${h}`).join(', ')}`);
  if (runStats.seedsFailed) lines.push(`⚠️ ${runStats.seedsFailed} of ${runStats.seedsListed + runStats.seedsFailed} seed account(s) could not be listed`);
  if (runStats.readStopped) lines.push(`⚠️ reader stopped at its limit: \`${runStats.readStopped.slice(0, 120)}\``);
  const proposed = Object.values(loadSeeds()).filter((x) => x.status === 'proposed').length;
  if (proposed) lines.push(`${proposed} proposed seed account(s) waiting — \`pnpm crm:tiktok-seeds\``);
  return lines.join('\n');
}

// ── main ─────────────────────────────────────────────────────────────────────
/** Is this process still there? EPERM means it exists under another user — alive too. */
const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/**
 * The lock holds `<pid> <ms>`. A run whose process is alive keeps it, however long sleep has
 * paused it (11-01: an 18:00 run slept until 02:00 and then finished) — up to 20 h, past which a
 * recycled PID is likelier than a run. A dead holder's lock is taken over at once. The old
 * format (time only) keeps the old rule: under 3 h old means held.
 */
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  mkdirSync(DATA, { recursive: true });
  if (existsSync(LOCK)) {
    const [first, second] = readFileSync(LOCK, 'utf8').trim().split(/\s+/);
    const pid = second ? Number(first) : NaN;
    const age = Date.now() - Number(second ?? first);
    const held = Number.isInteger(pid) ? isAlive(pid) && age < 20 * 3600_000 : age < 3 * 3600_000;
    if (held) {
      console.log('another TikTok run holds the lock — nothing to do');
      process.exit(0);
    }
  }
  writeFileSync(LOCK, `${process.pid} ${Date.now()}`);
  return fn().finally(() => rmSync(LOCK, { force: true }));
}

async function main(): Promise<void> {
  switch (cmd) {
    case 'discover':
      return withLock(discover);
    case 'fetch':
      return withLock(fetchStage);
    case 'read':
      return withLock(readStage);
    case 'upsert':
      return withLock(async () => void (await upsert()));
    case 'requeue':
      return withLock(async () => requeue());
    case 'settle':
      return withLock(settle);
    case 'posts':
      return withLock(async () => void (await syncPosts()));
    case 'run':
      return withLock(async () => {
        requeue();
        await discover();
        await fetchStage();
        await readStage();
        const r = await upsert();
        if (APPLY) {
          try {
            runStats.posts = (await syncPosts()).created;
          } catch (e) {
            console.warn(`  ! posts: ${(e as Error).message.slice(0, 160)}`);
          }
        }
        // The /find agent only sees what is in Prisma; it used to wait for a
        // hand-run `crm:tiktok-mirror --apply`.
        // A failed mirror fails the run's record (it used to say "ok" with 0 new leads, 2026-11-03).
        let mirrorError = '';
        if (APPLY) {
          try {
            const m = await mirrorLeads(true);
            runStats.mirroredNew = m.created;
            runStats.mirroredChanged = m.written - m.created;
            await recordRun('mirror', true, `${m.created} new · ${m.written - m.created} updated · ${m.linked} linked (sweep)`);
            await (await import('../../src/lib/db')).db.$disconnect();
          } catch (e) {
            mirrorError = errorText(e).slice(0, 160);
            console.warn(`  ! mirror: ${mirrorError}`);
            await recordRun('mirror', false, `${mirrorError} (sweep)`).catch(() => {});
          }
        }
        // The trust gate publishes the intake's passing homes (nothing re-ran it after 11-15). Homes held only by
        // "photo-phone" pass once `tt:web` gives them a video; hermes/tiktok-sweep.sh runs the gate again after it.
        if (APPLY) {
          try {
            const { runGate } = await import('./listings-gate-run');
            const g = await runGate({ apply: true, source: 'TIKTOK', quiet: true });
            console.log(`  gate (TIKTOK): ${g.publish} published, ${g.hide} hidden, ${g.publicAfter} public`);
            await recordRun('listings:gate', true, `${g.publish} published, ${g.hide} hidden, ${g.publicAfter} public (sweep)`);
          } catch (e) {
            console.warn(`  ! gate: ${errorText(e).slice(0, 160)}`);
            await recordRun('listings:gate', false, `${errorText(e).slice(0, 160)} (sweep)`).catch(() => {});
          }
        }
        pruneFrames();
        if (APPLY && flag('notify')) await postToMkan(runSummary(r));
        if (APPLY) await recordRun('tiktok-sweep', !mirrorError, `${mirrorError ? `mirror failed: ${mirrorError} · ` : ''}found ${runStats.discovered} · fetched ${runStats.fetched} · read ${runStats.read} · ${r.homes} new home(s), ${r.hosts} new broker(s), ${runStats.mirroredNew} new lead(s)`);
      });
    case 'status':
      return status();
    case 'seeds':
      return seedsCmd();
    default:
      console.log(readFileSync(__filename, 'utf8').split('*/')[0]);
  }
}

main().catch(async (e) => {
  console.error(`\n❌ ${(e as Error).message}\n`);
  if (cmd === 'run' && APPLY) await recordRun('tiktok-sweep', false, (e as Error).message).catch(() => {});
  process.exit(1);
});
