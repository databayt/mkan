/**
 * Posts the day's rendered TikTok videos to @mkan.rw — no phone step.
 *
 *   pnpm tt:upload [--date=YYYY-MM-DD] [--dry] [--notify] [--spread | --upto=<n>]
 *   pnpm tt:upload --plan [--spread [--at=HH:MM] | --upto=<n>]     what this slot would post — no browser, posts nothing
 *   pnpm tt:upload --file=<mp4> --caption=<txt> [--aigc] [--dry]   one ad-hoc video
 *   pnpm tt:upload --foreign=<handle> --file=<mp4> --caption=<txt> [--aigc] [--dry]   one video for ANOTHER brand's own Chrome (see foreignMain)
 *
 * Drives TikTok Studio's web upload (tiktok.com/tiktokstudio/upload) in the
 * TikTok jobs' own Chrome (tiktok-browser.ts: headless, one profile, :9223 —
 * never Abdout's vault, never a window), signed in as @mkan.rw. TikTok's Content
 * Posting API stays private until an app audit passes (kun#168); switch this
 * file to the API then.
 *
 * What goes out each day (tt:run made it at 07:00): one post per queued home —
 * <date>/<ref>.mp4 + <ref>.txt, the broker's own footage cleaned of every text
 * and logo, their own sound kept, the caption carrying the code, the WhatsApp
 * number and the broker's credit. Nothing generated is in it (the upscale only
 * sharpens the real footage), so the AI-content label is switched OFF; an
 * ad-hoc --file post can still ask for it with --aigc. No carousels, no photo
 * posts, no picture videos (2026-11-05).
 * A per-day `uploads.json` keeps a rerun from posting twice. A posted home is
 * stamped in posted.json, so it rests 30 days like a hand-posted one, and its
 * TikTokPost row turns POSTED (with the post's URL when Studio shows it) or
 * FAILED with the reason.
 *
 * --spread (2026-11-07): the day's posts go out one by one through the day's slots: 07:00, 08:30,
 * 12:30, 13:30, then every 30 minutes from 17:00 to 21:30, when Kigali scrolls (SLOT_TIMES). Each
 * slot posts its share of the day's queue (slotQuota): an even spread over the slots whatever the
 * day's count, with a missed slot caught up at most two at a time. Videos are rendered ahead by
 * the slots before (tt:render --ahead), so a post goes out on the minute. A clean slot posts
 * nothing to #mkan until the day's last home is up. --upto=<n> instead brings the day to n posts.
 * A piece counts as out once it is in uploads.json or pending.json, and nothing
 * clicked-but-unconfirmed is posted twice.
 *
 * --dry fills everything (file, caption, label) and stops before Post, saving a
 * screenshot next to the video. Env: TIKTOK_CDP (default http://127.0.0.1:9223).
 */
import { config } from 'dotenv';
config({ override: true });

import { refuseUnattended } from '../unattended';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { Page, Response } from 'playwright';
import { postToMkan, recordRun } from './notify';
import { TT_CDP, armDeadline, cdpUp, closeStaleTabs, isVault, loginState, openTikTok, requireLogin, ttPage } from './tiktok-browser';
import { DeadlineError, envMinutes, withDeadline } from './tiktok-guard-pure';
import { CADENCE, clock, dayPieces, errorText, kigaliMinute, postsInWindow, refInText, settlePending, slotQuota, studioLostTheForm, uploadInProgress, uploadTimeoutMs, windowRoom, type Ledger, type PagePost, type Settled } from './tiktok-post-pure';
import { readPage } from './tiktok-page-read';
import { ownTikTok } from './tiktok-pure';
import { loadPool } from './tiktok-short-code';
import { shortCodeOn } from './tiktok-short-code-pure';
import { cardStale, parseSoundRow, pickSound, type SoundUse } from './tiktok-v2-pure';

const argv = (n: string, d = ''): string => {
  const h = process.argv.find((a) => a.startsWith(`--${n}=`));
  return h ? h.slice(n.length + 3) : d;
};
const flag = (n: string): boolean => process.argv.includes(`--${n}`);

const DATA = join(__dirname, '.data', 'tiktok-post');
const LEDGER = join(DATA, 'posted.json');
const date = argv('date', new Date().toISOString().slice(0, 10));
const DAY = join(DATA, date);
const UPLOADS = join(DAY, 'uploads.json');
// Clicked Post, confirmation not seen yet. TikTok may well have it: a retry must not post it again
// (a later upload slot, or kun's supervisor re-running the day's post). Cleared on confirmation, or by hand.
const PENDING = join(DAY, 'pending.json');
// --foreign=<handle> (2026-12-11, kun#362): a video for another brand's TikTok page, posted from that brand's own
// Chrome (TIKTOK_CDP, never :9223) by kun's scripts/social-tiktok-studio.mjs. Nothing of mkan's is touched: no day
// folder, uploads/pending/posted ledgers, 24 h cap, TikTokPost rows, #mkan lines or run record. See foreignMain.
const foreign = argv('foreign').replace(/^@/, '');
const PAGE = foreign || ownTikTok().handle;
const UPLOAD_URL = 'https://www.tiktok.com/tiktokstudio/upload?lang=en';
const dry = flag('dry');

interface Piece {
  key: string; // the home's ref
  mp4: string;
  caption: string;
  aigc: boolean;
  /** The home's TikTokPost row (tt:pick wrote it into queue.json). */
  postId?: string;
  /** Format v2 (its <ref>.meta.json says so): it gets a TikTok sound at upload, the original muted. */
  v2?: boolean;
  /** Text to find the post's row by on Studio's content list, when the key (a ref in mkan's captions) is not in it. */
  match?: string;
}

/** Post was clicked in this run: from then on a failure may still be a live post (foreignMain reports it as unknown). */
let clicked = false;
/** The piece being posted right now (the run's deadline records it). */
let inFlight: Piece | null = null;

/**
 * A confirmed post no longer needs its render leftovers (2026-11-29: the Mac sat at 10 GB free): the
 * cleaned mezzanine, the FilmCraft project that points at it, and the cached broker video the render
 * read (named in `<ref>.meta.json`). The reel itself and its caption stay for --repost; the day's
 * age prune removes the reel after 3 days. Best effort, never throws.
 */
function cleanAfterPost(piece: Piece): void {
  try {
    const dir = dirname(piece.mp4);
    for (const f of [`${piece.key}.clean.mp4`, `${piece.key}.fcproj`]) rmSync(join(dir, f), { force: true });
    const metaPath = join(dir, `${piece.key}.meta.json`);
    const source = existsSync(metaPath) ? (JSON.parse(readFileSync(metaPath, 'utf8')) as { source?: string }).source : undefined;
    if (source && /^\d{8,}\.mp4$/.test(source)) rmSync(join(DATA, 'src', source), { force: true });
  } catch {
    /* a leftover is only disk */
  }
}

const readJson = <T>(p: string, d: T): T => (existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as T) : d);

function todaysPieces(): Piece[] {
  const file = argv('file');
  // preview/ holds renders made for a look or a broker's ask (any listing, consent or not), dry/ holds
  // dry-run renders: never posted.
  if (file && /[\\/](preview|dry)[\\/]/.test(file)) throw new Error(`${file} is a preview or dry-run render — those are never posted`);
  if (file) return [{ key: basename(file, '.mp4'), mp4: file, caption: readFileSync(argv('caption'), 'utf8'), aigc: flag('aigc') }];
  const out: Piece[] = [];
  const queue = readJson<{ id: number; code: string | null; postId?: string }[]>(join(DAY, 'queue.json'), []);
  for (const r of queue) {
    const ref = r.code?.trim() || `K${r.id}`;
    const mp4 = join(DAY, `${ref}.mp4`);
    // A REJECTED render leaves no mp4, so it never gets here.
    const meta = readJson<{ format?: string; card?: { format?: string } | null }>(join(DAY, `${ref}.meta.json`), {});
    // Made under the other card: set aside, so the next render pass (tt:render --ahead) makes it again with this one.
    if (existsSync(mp4) && cardStale(meta)) {
      if (!dry) renameSync(mp4, join(DAY, `${ref}.stale-card.mp4`));
      console.warn(`  ~ ${ref}: rendered with the ${meta.card?.format ?? 'v2'} card, not the one in force — set aside to render again`);
      continue;
    }
    if (existsSync(mp4) && existsSync(join(DAY, `${ref}.txt`))) out.push({ key: ref, mp4, caption: readFileSync(join(DAY, `${ref}.txt`), 'utf8'), aigc: false, postId: r.postId, v2: meta.format === 'v2' });
  }
  return out;
}

// The TikTok jobs' own headless Chrome (tiktok-browser.ts): never the vault, never a window.

/** TikTok Studio throws tours and "turn on content checks?" prompts; none of them is the post. */
async function dismissPrompts(p: Page): Promise<void> {
  // Feature tours (react-joyride) lay an overlay over the whole form.
  for (let i = 0; i < 6 && (await p.locator('.react-joyride__overlay, .react-joyride__tooltip').first().isVisible().catch(() => false)); i++) {
    const skip = p.locator('.react-joyride__tooltip button').filter({ hasText: /skip|got it|done|close|next/i }).last();
    if (await skip.isVisible().catch(() => false)) await skip.click({ force: true }).catch(() => {});
    else await p.keyboard.press('Escape');
    await p.waitForTimeout(800);
  }
  await p.evaluate(() => document.getElementById('react-joyride-portal')?.remove()).catch(() => {});
  const modal = p.locator('.TUXModal-overlay, [role="dialog"]');
  for (let i = 0; i < 4 && (await modal.first().isVisible().catch(() => false)); i++) {
    const m = modal.first();
    const text = await m.innerText().catch(() => '');
    // The copyright/muted-music check is worth having; every other prompt is a tour.
    const name = /content checks/i.test(text) ? /^turn on$/i : /^(got it|not now|skip|close|cancel)$/i;
    const b = m.getByRole('button', { name }).first();
    if (!(await b.isVisible().catch(() => false))) break;
    await b.click().catch(() => {});
    await p.waitForTimeout(1000);
  }
}

/** A run that died mid-upload leaves a draft banner: discard it so the new file takes. */
async function discardDraft(p: Page): Promise<void> {
  const discard = p.getByRole('button', { name: /^discard$/i });
  if (!(await discard.first().isVisible().catch(() => false))) return;
  await discard.first().click();
  await p.waitForTimeout(1000);
  const confirm = p.locator('.TUXModal-overlay, [role="dialog"]').getByRole('button', { name: /^discard$/i });
  if (await confirm.first().isVisible().catch(() => false)) await confirm.first().click();
  await p.waitForTimeout(1500);
}

const EDITOR = '.public-DraftEditor-content, div[contenteditable="true"]';

/**
 * The upload page with the file in and the caption editor on screen. Studio has
 * sat on a half-built form after the file went in (11-05: "locator.waitFor
 * Timeout … DraftEditor-content"): the page is reloaded once and the file put in
 * again before the run gives up on this piece.
 */
async function openForm(p: Page, piece: Piece): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      if (attempt === 1) await p.goto(UPLOAD_URL, { waitUntil: 'domcontentloaded' });
      else await p.reload({ waitUntil: 'domcontentloaded' });
    } catch (e) {
      // Studio re-navigates itself while it boots (Chrome 158, 12-10: every slot died on
      // "net::ERR_ABORTED" though the page then loaded). Wait it out; the file input decides below.
      if (!/ERR_ABORTED|frame was detached/.test((e as Error).message)) throw e;
      await p.waitForLoadState('domcontentloaded', { timeout: 60_000 }).catch(() => {});
    }
    if (/\/login/.test(p.url()) || (await p.locator('input[type=file]').count().catch(() => 0)) === 0) {
      await p.waitForTimeout(6000);
      if (/\/login/.test(p.url())) throw new Error(`the vault Chrome is logged out of TikTok — scan the QR at ${UPLOAD_URL} with @${PAGE} on the phone`);
    }
    await discardDraft(p);
    await dismissPrompts(p);
    const input = p.locator('input[type=file]').first();
    await input.waitFor({ state: 'attached', timeout: 60_000 });
    // Over CDP the file's bytes cross the wire: 29 MB took 49 s on 12-02, past Playwright's 30 s default.
    await input.setInputFiles(piece.mp4, { timeout: uploadTimeoutMs(statSync(piece.mp4).size) });
    try {
      await p.locator(EDITOR).first().waitFor({ state: 'visible', timeout: attempt === 1 ? 90_000 : 150_000 });
      return;
    } catch (e) {
      const shot = join(dirname(piece.mp4), `${piece.key}.editor-timeout.png`);
      await p.screenshot({ path: shot, fullPage: true }).catch(() => {});
      if (attempt >= 2) throw new Error(`the caption editor never appeared, after one reload (screenshot ${shot})`);
      console.warn(`  … ${piece.key}: the caption editor did not appear (${(e as Error).message.split('\n')[0]}) — reloading once`);
    }
  }
}

async function setCaption(p: Page, text: string): Promise<void> {
  const box = p.locator(EDITOR).first();
  const first = text.trim().split('\n')[0]!.trim();
  for (let attempt = 1; attempt <= 2; attempt++) {
    await box.waitFor({ state: 'visible', timeout: 60_000 });
    await dismissPrompts(p);
    await box.click();
    // The editor starts with the file name in it.
    await p.keyboard.press('Meta+A');
    await p.keyboard.press('Backspace');
    // Draft.js ignores synthetic input events but takes a paste whole — newlines, emoji, hashtags.
    await box.evaluate((el, t) => {
      const dt = new DataTransfer();
      dt.setData('text/plain', t);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }, text.trim());
    await p.waitForTimeout(1000);
    await p.keyboard.press('Escape').catch(() => {}); // a trailing hashtag opens the suggestion list
    const got = (await box.innerText().catch(() => '')).trim();
    if (got.startsWith(first)) return;
    if (attempt === 2) throw new Error(`caption did not take — the box reads "${got.slice(0, 60)}"`);
    await p.waitForTimeout(3000);
  }
}

/**
 * The AI-generated label, set to `on`. A listing video is real footage (the
 * upscale sharpens it, nothing is generated), so it goes out with the label
 * OFF — and Studio may remember the last post's setting, so it is checked
 * either way. No switch on the form means TikTok's default: off.
 */
async function setAigc(p: Page, on: boolean): Promise<void> {
  const more = p.getByText(/^show more$/i).first();
  if (await more.isVisible().catch(() => false)) await more.click();
  const sw = p.locator('[data-e2e="aigc_container"] .Switch__content').first();
  if (!on && !(await sw.isVisible({ timeout: 8000 }).catch(() => false))) return;
  await sw.waitFor({ timeout: 15_000 });
  if (((await sw.getAttribute('aria-checked')) === 'true') !== on) await sw.click();
  // First time on, TikTok explains the label in a dialog.
  if (on) {
    const turnOn = p.locator('.TUXModal-overlay, [role="dialog"]').getByRole('button', { name: /^turn on$/i });
    if (await turnOn.first().isVisible({ timeout: 3000 }).catch(() => false)) await turnOn.first().click();
  }
  await p.waitForTimeout(800);
  if (((await sw.getAttribute('aria-checked')) === 'true') !== on) throw new Error(`the AI-generated label would not switch ${on ? 'on' : 'off'}`);
}

/** A post's id in a Studio API answer: item_id / aweme_id / video_id, 17–20 digits. */
const ID_IN_JSON = /"(?:item_id|aweme_id|video_id|itemId|awemeId)"\s*:\s*"?(\d{17,20})/;

/**
 * Where the post went, best effort: Studio's own answer to the publish call
 * (watched while Post is clicked), else the newest row on Studio's content list
 * whose text carries the ref. Null when neither shows it — tt:stats fills the
 * URL in later by the ref in the caption.
 */
async function postedUrl(p: Page, piece: Piece, seen: Set<string>): Promise<{ url: string; id: string } | null> {
  const id = [...seen][0];
  if (id) return { id, url: `https://www.tiktok.com/@${PAGE}/video/${id}` };
  try {
    if (!/tiktokstudio\/content/.test(p.url())) await p.goto('https://www.tiktok.com/tiktokstudio/content', { waitUntil: 'domcontentloaded', timeout: 30_000 });
    for (let i = 0; i < 8; i++) {
      const hit = await p.evaluate((ref) => {
        for (const a of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/video/"]'))) {
          const row = a.closest('[data-tt*="row"], [class*="row"], tr, li') ?? a.parentElement?.parentElement ?? a;
          if ((row.textContent ?? '').includes(ref)) return a.href;
        }
        return null;
      }, piece.match ?? piece.key);
      const m = hit?.match(/\/video\/(\d{15,20})/);
      if (m) return { id: m[1]!, url: `https://www.tiktok.com/@${PAGE}/video/${m[1]}` };
      await p.waitForTimeout(5000);
    }
  } catch {
    /* the URL is a nice-to-have; the post is out */
  }
  return null;
}

const SOUNDS = join(DATA, 'sounds.json');

/** The video's length, for a track at least as long. */
function videoSecs(mp4: string): number {
  try {
    return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp4], { encoding: 'utf8' }).trim()) || 30;
  } catch {
    return 30;
  }
}

/**
 * Format v2's music (Abdout, 2026-11-09): a trending track from TikTok's Commercial Music Library,
 * added in Studio's own editor, the broker's audio muted. Learned from the 11-09 probe of the
 * upload page: Sounds opens a timeline editor; its filter offers "Commercial use"; each row's last
 * button ("+") adds the track as a second track; the speaker on the video track (.TrackOperation__item button)
 * mutes the original (VolumeUp → VolumeMute); Save returns to the form. Any failure leaves the
 * editor unsaved and the post goes out with the file's own audio (cleaned, loudness-levelled) —
 * the result line says so. TIKTOK_SOUND=off skips the step.
 */
async function addSound(p: Page, piece: Piece): Promise<string> {
  if (!piece.v2 || (process.env.TIKTOK_SOUND ?? '').trim() === 'off') return 'file audio';
  const shot = (name: string) => p.screenshot({ path: join(dirname(piece.mp4), `${piece.key}.${name}.png`) }).catch(() => {});
  let opened = false;
  try {
    await p.getByRole('button', { name: /^sounds$/i }).first().click({ timeout: 30_000 });
    opened = true;
    await p.waitForTimeout(4000);
    const gotIt = p.getByRole('button', { name: /^got it$/i }).first();
    if (await gotIt.isVisible().catch(() => false)) await gotIt.click();
    // Only what TikTok licenses for a business's posts.
    const search = p.getByRole('textbox', { name: /search sounds/i }).first();
    const box = await search.boundingBox();
    if (!box) throw new Error('no sound search box');
    await p.mouse.click(box.x + box.width + 26, box.y + box.height / 2);
    await p.getByText(/^Commercial use$/).first().click({ timeout: 10_000 });
    await p.waitForTimeout(2500);
    await p.keyboard.press('Escape');
    await p.waitForTimeout(800);
    const items = p.getByRole('tabpanel').getByRole('listitem');
    const rows = (await items.allInnerTexts()).map(parseSoundRow);
    const used = readJson<SoundUse[]>(SOUNDS, []);
    const i = pickSound(rows, used, videoSecs(piece.mp4));
    if (i < 0) throw new Error(`no fresh commercial track among ${rows.length}`);
    const pick = rows[i]!;
    const row = items.nth(i);
    await row.hover();
    await row.getByRole('button').last().click();
    // The track lands on the timeline as a second track. Each track's speaker is a button in its
    // .TrackOperation__item (Studio's editor since ~12-01; .volume-btn before, which left every post on file audio).
    const speakers = p.locator('.TrackOperation__item button').filter({ has: p.locator('[data-testid^="Volume"]') });
    await speakers.nth(1).waitFor({ timeout: 20_000 });
    // Mute the broker's audio on the video track, and check it took.
    const videoTrack = speakers.first();
    if (!(await videoTrack.locator('[data-testid="VolumeMute"]').count())) await videoTrack.click();
    await p.waitForTimeout(800);
    if (!(await videoTrack.locator('[data-testid="VolumeMute"]').count())) throw new Error('the original audio would not mute');
    await shot('sound');
    await p.getByRole('button', { name: /^save$/i }).first().click();
    await p.locator(EDITOR).first().waitFor({ state: 'visible', timeout: 60_000 });
    await p.waitForTimeout(2000);
    used.push({ ref: piece.key, title: pick.title, artist: pick.artist, at: new Date().toISOString() });
    writeFileSync(SOUNDS, JSON.stringify(used.slice(-500), null, 2));
    return `sound "${pick.title}" by ${pick.artist}, original muted`;
  } catch (e) {
    await shot('sound-failed');
    if (opened) {
      // Leave the editor without its changes.
      const cancel = p.getByRole('button', { name: /^cancel$/i }).first();
      if (await cancel.isVisible().catch(() => false)) {
        await cancel.click().catch(() => {});
        await p.waitForTimeout(1200);
        const confirm = p.locator('.TUXModal-overlay, [role="dialog"]').getByRole('button', { name: /^(discard|leave|exit|discard changes|don't save)$/i });
        if (await confirm.first().isVisible().catch(() => false)) await confirm.first().click().catch(() => {});
      }
      await p.locator(EDITOR).first().waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {});
    }
    return `file audio (the TikTok sound did not take: ${(e as Error).message.split('\n')[0]!.slice(0, 120)})`;
  }
}

async function postOne(p: Page, piece: Piece): Promise<{ result: string; url?: string; id?: string }> {
  await openForm(p, piece);
  await p.waitForTimeout(3000);
  await dismissPrompts(p);
  // The sound before the caption: Studio's editor may rebuild the form behind it.
  const sound = await addSound(p, piece);
  await dismissPrompts(p);
  await setCaption(p, piece.caption);
  await dismissPrompts(p);
  await setAigc(p, piece.aigc);
  await dismissPrompts(p);

  const post = p.locator('button[data-e2e="post_video_button"]').or(p.getByRole('button', { name: /^post$/i })).first();
  // Post stays disabled until the upload finishes processing — and even enabled, Studio says
  // "Checks can only start after the file is uploaded" while the file is still going up (11-15).
  // Never click before both are clear; a click too early lost the draft (K6671, K6785).
  const shot = join(dirname(piece.mp4), `${piece.key}.upload.png`);
  const mb = statSync(piece.mp4).size / (1024 * 1024);
  const limit = uploadTimeoutMs(statSync(piece.mp4).size);
  const started = Date.now();
  await post.waitFor({ timeout: 120_000 });
  let finished = false;
  while (Date.now() - started < limit) {
    const disabled = await post.isDisabled().catch(() => true);
    const text = await p.locator('body').innerText().catch(() => '');
    if (!disabled && !uploadInProgress(text)) {
      // Stable for a few seconds, not a flicker between states.
      await p.waitForTimeout(4000);
      if (!(await post.isDisabled().catch(() => true)) && !uploadInProgress(await p.locator('body').innerText().catch(() => ''))) {
        finished = true;
        break;
      }
    }
    await p.waitForTimeout(3000);
  }
  await p.screenshot({ path: shot, fullPage: true });
  if (!finished) throw new Error(`upload never finished (${mb.toFixed(0)} MB in ${Math.round(limit / 60_000)} min)`);
  if (dry) return { result: `dry run — filled, not posted (${shot}); ${sound}` };

  // Studio's answer to the publish call names the new post: watch for it while Post is clicked.
  const ids = new Set<string>();
  const watch = (res: Response) => {
    const u = res.url();
    if (!/tiktok\.com/.test(u) || !/post|publish|create|project/i.test(u)) return;
    res.text().then((t) => {
      const m = t.match(ID_IN_JSON);
      if (m) ids.add(m[1]!);
    }).catch(() => {});
  };
  p.on('response', watch);
  try {
    if (!foreign) {
      const pending = readJson<Record<string, string>>(PENDING, {});
      pending[piece.key] = new Date().toISOString();
      writeFileSync(PENDING, JSON.stringify(pending, null, 2));
    }
    clicked = true;
    await post.click();
    // A pending copyright/content check asks once more.
    const now = p.getByRole('button', { name: /^post now$/i });
    if (await now.first().isVisible({ timeout: 5000 }).catch(() => false)) await now.first().click();
    await p.waitForURL(/tiktokstudio\/content|\/manage/, { timeout: 180_000 }).catch(async () => {
      if (!(await p.getByText(/(uploaded|posted|being processed)/i).first().isVisible().catch(() => false))) {
        await p.screenshot({ path: shot, fullPage: true });
        throw new Error(`no confirmation after Post (screenshot ${shot})`);
      }
    });
    await p.waitForTimeout(3000);
    // Back at the picker, or "wasn't saved": the click did not post anything.
    if (studioLostTheForm(await p.locator('body').innerText().catch(() => ''))) {
      clicked = false; // the click posted nothing
      if (!foreign) {
        const left = readJson<Record<string, string>>(PENDING, {});
        delete left[piece.key];
        writeFileSync(PENDING, JSON.stringify(left, null, 2));
      }
      await p.screenshot({ path: shot, fullPage: true });
      throw new Error(`Studio lost the draft after Post (screenshot ${shot})`);
    }
  } finally {
    p.off('response', watch);
  }
  const where = await postedUrl(p, piece, ids);
  return { result: `${where ? `posted — ${where.url}` : 'posted (URL not shown yet — tt:stats fills it in)'}; ${sound}`, ...(where ?? {}) };
}

/** Post was clicked for this piece and nothing has confirmed or cleared it (pending.json is written just before the click). */
const unconfirmedNow = (piece: Piece): boolean => !!readJson<Record<string, string>>(PENDING, {})[piece.key];

/** The home's TikTokPost row, written without ever stopping the upload. */
async function markRow(piece: Piece, data: Record<string, unknown>): Promise<void> {
  if (!piece.postId || dry) return;
  try {
    const { db } = await import('../../src/lib/db');
    await db.tikTokPost.update({ where: { id: piece.postId }, data, select: { id: true } });
  } catch (e) {
    console.warn(`  ! TikTokPost ${piece.key}: ${errorText(e).slice(0, 160)}`);
  }
}

/**
 * How many pieces this slot may post. --spread (the Hermes slots since 2026-11-07): its share of
 * the day, slotQuota over the whole queue, rendered or not, less the rejected renders. --upto=<n>:
 * the day is at n once this slot is done. Neither: everything rendered.
 */
function slotCap(pieces: Piece[], done: Record<string, string>, pending: Record<string, string>, minute = kigaliMinute()): { out: number; room: number; total: number } {
  if (flag('spread')) {
    const queue = readJson<{ id: number; code: string | null }[]>(join(DAY, 'queue.json'), []).map((r) => r.code?.trim() || `K${r.id}`);
    const s = dayPieces(queue, existsSync(DAY) ? readdirSync(DAY) : [], done, pending);
    return { out: s.out, room: slotQuota(s.total, s.out, minute), total: s.total };
  }
  const out = pieces.filter((x) => done[x.key] || pending[x.key]).length;
  const upto = Number.parseInt(argv('upto'), 10);
  return { out, room: Number.isFinite(upto) ? Math.max(0, upto - out) : Infinity, total: pieces.length };
}

/** The 24 h cap in force: cadence.json's cap, else the default (a missing file is "just set"). */
function cadenceCap(): number {
  try {
    const j = JSON.parse(readFileSync(join(__dirname, '.data', 'tiktok', 'cadence.json'), 'utf8')) as { cap?: unknown };
    if (typeof j.cap === 'number' && Number.isInteger(j.cap) && j.cap >= 1) return j.cap;
  } catch {
    /* default */
  }
  return CADENCE.defaultCap;
}

/**
 * When every post in the last 24 h went up: yesterday's and today's uploads.json plus clicked-and-
 * waiting pending.json (both by day folder), and the ledger table's POSTED rows when the DB answers,
 * whichever counts more (a post made by hand sits only in the table).
 */
async function postedAts24h(now = Date.now()): Promise<number[]> {
  const local: number[] = [];
  for (const d of [date, new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)]) {
    for (const f of ['uploads.json', 'pending.json']) {
      for (const v of Object.values(readJson<Record<string, string>>(join(DATA, d, f), {}))) {
        const t = Date.parse(v);
        if (Number.isFinite(t)) local.push(t);
      }
    }
  }
  let table: number[] = [];
  try {
    const { db } = await import('../../src/lib/db');
    const rows = await db.tikTokPost.findMany({ where: { status: 'POSTED', postedAt: { gt: new Date(now - CADENCE.windowH * 3_600_000) } }, select: { postedAt: true } });
    table = rows.map((r) => r.postedAt!.getTime());
    await db.$disconnect().catch(() => {}); // reconnects lazily if markRow needs it
  } catch (e) {
    console.warn(`  ! 24 h cap: ledger table not read (${errorText(e).slice(0, 100)}); counting the day folders only`);
  }
  return postsInWindow(table, now) > postsInWindow(local, now) ? table : local;
}

/** The slot's room under the 24 h cap, with the line that says so when it bites. */
async function capRoom(room: number, now = Date.now()): Promise<{ room: number; note: string | null }> {
  if (flag('force')) return { room, note: null };
  const cap = cadenceCap();
  const ats = await postedAts24h(now);
  const wr = windowRoom(cap, ats, now);
  if (wr >= room) return { room, note: null };
  const out = postsInWindow(ats, now);
  return { room: wr, note: `24 h cap ${cap}: ${out} out in the last 24 h, this slot ${wr ? `posts ${wr}` : 'waits'}` };
}

/** --plan: the slot's dry run — which pieces it would post, read from the day's files only. --at=HH:MM plays another slot's time. */
const dayBefore = (d: string): string => new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** The page's recent posts, one yt-dlp read; null when it cannot be read. */
async function pagePosts(): Promise<PagePost[] | null> {
  const secUid = (process.env.TIKTOK_PAGE_SECUID ?? '').trim();
  try {
    const raw = await readPage(secUid ? `tiktokuser:${secUid}` : `https://www.tiktok.com/@${PAGE}`, PAGE);
    const entries = (JSON.parse(raw) as { entries?: Record<string, unknown>[] }).entries ?? [];
    const out: PagePost[] = [];
    // Lever 14: a caption that says only "send 72" names its home through the pool.
    const shortPool = shortCodeOn() ? await loadPool().catch(() => null) : null;
    for (const v of entries) {
      const ref = refInText((v.description as string) ?? (v.title as string), shortPool ? { pool: shortPool, at: Number(v.timestamp ?? 0) * 1000 } : undefined);
      const id = String(v.id ?? '');
      if (!ref) continue;
      out.push({ ref, at: Number(v.timestamp ?? 0) * 1000, id, url: (v.url as string) || `https://www.tiktok.com/@${PAGE}/video/${id}` });
    }
    return out;
  } catch (e) {
    console.warn(`  ! settle: page not read (${errorText(e).slice(0, 140)}) — pending stays as it is`);
    return null;
  }
}

/**
 * Pending keys of today and yesterday, settled from the page: found = posted, never appeared after
 * 2 h = retried (--plan only says so). Returns today's still-unresolved and waiting keys.
 */
async function settleStale(write: boolean): Promise<Settled> {
  const total: Settled = { posted: [], retry: [], keep: [], waiting: [] };
  const days = [dayBefore(date), date].map((d) => ({ d, dir: join(DATA, d) }));
  const jobs = days.map((x) => ({ ...x, pend: readJson<Record<string, string>>(join(x.dir, 'pending.json'), {}) })).filter((x) => Object.keys(x.pend).length);
  if (!jobs.length) return total;
  const now = Date.now();
  // Only a key old enough to judge needs the page.
  const needsPage = jobs.some((x) => Object.values(x.pend).some((iso) => now - Date.parse(iso) >= 30 * 60_000));
  const posts = needsPage ? await pagePosts() : null;
  for (const { d, dir, pend } of jobs) {
    const r = settlePending(pend, posts, now);
    const uploadsPath = join(dir, 'uploads.json');
    const queue = readJson<{ id: number; code: string | null; postId?: string }[]>(join(dir, 'queue.json'), []);
    const rowOf = (key: string): Piece => ({ key, mp4: '', caption: '', aigc: false, postId: queue.find((q) => (q.code?.trim() || `K${q.id}`) === key)?.postId });
    const ledger = readJson<Ledger>(LEDGER, {});
    for (const x of r.posted) {
      console.log(`  settled: ${x.key} (${d}) was up — ${x.url}`);
      if (!write) continue;
      const up = readJson<Record<string, string>>(uploadsPath, {});
      up[x.key] = new Date(x.at).toISOString();
      writeFileSync(uploadsPath, JSON.stringify(up, null, 2));
      if (ledger[x.key]) ledger[x.key] = { ...ledger[x.key]!, postedAt: up[x.key], url: x.url };
      await markRow(rowOf(x.key), { status: 'POSTED', postedAt: new Date(x.at), reason: null, tiktokUrl: x.url, tiktokId: x.id });
    }
    for (const key of r.retry) {
      console.log(`  settled: ${key} (${d}) clicked ${pend[key]!.slice(11, 16)} UTC, never appeared on the page — ${write ? 'retried' : 'would retry'}${d === date ? '' : ' (an earlier day: not re-posted today)'}`);
      if (write) await markRow(rowOf(key), { reason: 'Post clicked, never appeared on the page — retried' });
    }
    if (write) {
      const left = { ...pend };
      for (const x of r.posted) delete left[x.key];
      for (const k of r.retry) delete left[k];
      writeFileSync(join(dir, 'pending.json'), JSON.stringify(left, null, 2));
      writeFileSync(LEDGER, JSON.stringify(ledger, null, 2));
    }
    if (d === date) {
      total.posted.push(...r.posted);
      total.retry.push(...r.retry);
      total.keep.push(...r.keep);
      total.waiting.push(...r.waiting);
    } else {
      // Yesterday's leftovers still count for the job's colour.
      total.keep.push(...r.keep.map((k) => `${d}:${k}`));
      total.waiting.push(...r.waiting.map((k) => `${d}:${k}`));
    }
  }
  return total;
}

async function plan(): Promise<void> {
  const pieces = todaysPieces();
  const done = readJson<Record<string, string>>(UPLOADS, {});
  const pending = readJson<Record<string, string>>(PENDING, {});
  // The settle step, dry: what it would do, then the plan as if it had.
  const settled = await settleStale(false);
  for (const x of settled.posted) {
    done[x.key] = new Date(x.at).toISOString();
    delete pending[x.key];
  }
  for (const k of settled.retry) delete pending[k];
  for (const k of settled.waiting) console.log(`  waiting: ${k} clicked recently — TikTok has not shown it yet`);
  const at = /^(\d{1,2}):(\d{2})$/.exec(argv('at'));
  const minute = at ? Number(at[1]) * 60 + Number(at[2]) : kigaliMinute();
  const sc = slotCap(pieces, done, pending, minute);
  const { out, total } = sc;
  const capped = await capRoom(sc.room);
  const room = capped.room;
  if (capped.note) console.log(capped.note);
  const due = pieces.filter((x) => !done[x.key] && !pending[x.key]);
  const now = due.slice(0, room === Infinity ? due.length : room);
  const mode = flag('spread') ? `spread, the ${clock(minute)} slot's share is ${room}` : `upto=${argv('upto') || 'all'}`;
  console.log(`${date}: ${total} in the day, ${pieces.length} rendered, ${out} out already, ${mode} → this slot posts ${now.length}${now.length ? `: ${now.map((x) => x.key).join(', ')}` : ''}; ${Math.max(0, total - out - now.length)} left for later slots`);
}

/**
 * --foreign=<handle>: one video for another brand's page (Balqalam, kun#362), in that brand's own Chrome.
 * Everything else in this file is mkan's bookkeeping and stays out: no day folder, no uploads/pending/posted
 * ledgers (the caller — kun's claim/report — owns "did it post"), no 24 h cap, no TikTokPost row, no #mkan
 * line, no run record, no mkan sound or v2 card (a foreign piece is never v2). The Chrome must be the brand's
 * (TIKTOK_CDP): :9223 and the vault are refused. It never wakes a Chrome (the default waker is mkan's agent).
 *
 * Output: one `TT_RESULT {json}` line the caller parses. Exit 0 posted (or --dry filled), 77 the Chrome is
 * logged out, 78 Post was clicked but never confirmed (it MAY be live: never re-send), 79 the Chrome is down,
 * 1 failed with nothing posted (safe to retry).
 */
async function foreignMain(): Promise<void> {
  const out = (r: Record<string, unknown>): void => console.log(`TT_RESULT ${JSON.stringify({ foreign, dry, ...r })}`);
  refuseUnattended('uploading to a public TikTok page');
  const mp4 = argv('file');
  const captionPath = argv('caption');
  if (!mp4 || !captionPath || !existsSync(mp4) || !existsSync(captionPath)) {
    out({ ok: false, unknown: false, error: '--foreign needs --file=<mp4> and --caption=<txt file>, both existing' });
    return void (process.exitCode = 1);
  }
  if (isVault(TT_CDP) || /:9223(\/|$)/.test(TT_CDP)) {
    out({ ok: false, unknown: false, error: `${TT_CDP} is mkan's (or the vault's) Chrome — set TIKTOK_CDP to the brand's own Chrome` });
    return void (process.exitCode = 1);
  }
  if (!(await cdpUp())) {
    out({ ok: false, unknown: false, chromeDown: true, error: `no Chrome answers on ${TT_CDP}` });
    return void (process.exitCode = 79);
  }
  const { browser, context } = await openTikTok();
  const caption = readFileSync(captionPath, 'utf8');
  const piece: Piece = { key: basename(mp4, '.mp4'), mp4, caption, aigc: flag('aigc'), match: caption.trim().split('\n')[0]!.trim().slice(0, 30) };
  const shot = join(dirname(mp4), `${piece.key}.upload.png`);
  let page: Page | null = null;
  try {
    if ((await loginState(context)) !== 'in') {
      out({ ok: false, unknown: false, needsLogin: true, error: `the Chrome on ${TT_CDP} is logged out of TikTok` });
      return void (process.exitCode = 77);
    }
    page = await ttPage(browser);
    const r = await postOne(page, piece);
    out({ ok: true, ...(r.url ? { url: r.url } : {}), ...(r.id ? { id: r.id } : {}), result: r.result, shot });
  } catch (e) {
    const unknown = clicked;
    out({ ok: false, unknown, error: errorText(e).slice(0, 400), shot });
    process.exitCode = unknown ? 78 : 1;
  } finally {
    await page?.close().catch(() => {});
    await browser.close().catch(() => {}); // detaches; the brand's Chrome keeps running
  }
}

async function main(): Promise<void> {
  if (foreign) return await foreignMain();
  if (flag('plan')) return await plan();
  refuseUnattended('uploading to the public TikTok page');
  // Stale clicked-but-unconfirmed keys settle from the page before anything is computed.
  const settled = await settleStale(!dry);
  const waiting = new Set(settled.waiting);
  const staleBefore = settled.keep.filter((k) => k.includes(':') && !waiting.has(k));
  const pieces = todaysPieces();
  const done = readJson<Record<string, string>>(UPLOADS, {});
  const pending = readJson<Record<string, string>>(PENDING, {});
  // --repost=<key>: Abdout looked at the profile and the piece is not there — post it again.
  const repost = argv('repost');
  if (repost && pending[repost]) {
    delete pending[repost];
    writeFileSync(PENDING, JSON.stringify(pending, null, 2));
  }
  const unsure = pieces.filter((x) => !done[x.key] && pending[x.key] && !flag('force'));
  const ready = pieces.filter((x) => flag('force') || (!done[x.key] && !pending[x.key]));
  const sc = slotCap(pieces, done, pending);
  const { out, total } = sc;
  const capped = await capRoom(sc.room);
  const room = capped.room;
  if (capped.note) console.log(capped.note);
  const due = room === Infinity || flag('force') ? ready : ready.slice(0, room);
  // --spread counts the homes that still have to render, too.
  const later = flag('spread') ? Math.max(0, total - out - due.length) : ready.length - due.length;
  if (ready.length && !due.length) return void console.log(`slot quota reached for ${date}: ${out} of ${total} out, ${later} left for the next slots`);
  const unsureLine = (key: string, at: string) => `• ⚠️ ${key}: Post was clicked at ${at.slice(11, 16)} UTC but TikTok never confirmed — look at @${PAGE}; if it is not there: \`pnpm tt:upload --repost=${key}\``;
  const hardUnsure = unsure.filter((x) => !waiting.has(x.key));
  const waitNote = unsure.length - hardUnsure.length ? `${unsure.length - hardUnsure.length} waiting for TikTok` : '';
  const unsureLines = hardUnsure.map((x) => unsureLine(x.key, pending[x.key]!));
  if (!due.length && !hardUnsure.length && !staleBefore.length) {
    if (waitNote) {
      console.log(`${waitNote}: ${unsure.filter((x) => waiting.has(x.key)).map((x) => x.key).join(', ')}`);
      if (!dry) await recordRun('tiktok-upload', true, `0/0 posted, ${waitNote}`);
      return;
    }
    if (flag('spread') && total > out) return void console.log(`nothing rendered to post yet for ${date}: ${out} of ${total} out, ${total - out} still to render`);
    return void console.log(pieces.length ? `all ${pieces.length} pieces for ${date} already posted` : `nothing rendered for ${date} — run tt:run`);
  }
  if (!due.length) {
    for (const l of [...unsureLines, ...staleBefore.map((k) => `• ⚠️ ${k}: still unconfirmed from an earlier day — look at @${PAGE}`)]) console.warn(l);
    if (flag('notify') && !dry) await postToMkan([`📲 *TikTok @${PAGE}* — nothing re-posted; needs a look:`, ...unsureLines].join('\n'));
    process.exitCode = 77; // needs Abdout: kun's job-run/lanes record it so, and nothing re-runs it
    return;
  }

  const { browser, context } = await openTikTok();
  // The preflight: a logged-out profile is read from the cookie jar, not found by 25 /login redirects a day.
  if (!(await requireLogin(context, 'tt:upload'))) {
    await browser.close().catch(() => {});
    if (!dry) await recordRun('tiktok-upload', false, 'logged out of TikTok — pnpm tt:login');
    process.exitCode = 77; // needs Abdout: one #mkan line went out, nothing re-runs it
    return;
  }
  // Tabs left by a job that died (a kill skips its finally) — never a live job's: the inbox pass and this
  // upload each close only the tab they opened (the registry in tiktok-browser.ts).
  const swept = await closeStaleTabs(browser).catch(() => 0);
  if (swept) console.log(`  … ${swept} tab(s) left by a dead job closed`);
  // The whole run has a clock (2026-12-14: an evening slot ran its 90 min and was killed, exit 143).
  // Past it the piece in flight is recorded failed — or left "clicked, unconfirmed" when Post was
  // already pressed — the tab closes and the run exits 124; the pieces stay unposted for the retry job.
  // A slot posts up to two pieces (MAX_PER_SLOT), each with its own 30 min limit: the run's limit sits above both, so it is the last resort.
  const runMin = envMinutes(process.env.TIKTOK_UPLOAD_DEADLINE_MIN, 65, 5);
  armDeadline('tt:upload', runMin * 60_000, async (why) => {
    const piece = inFlight;
    if (dry || !piece) return;
    if (unconfirmedNow(piece)) await markRow(piece, { reason: `Post clicked, never confirmed: ${why}`.slice(0, 500) });
    else await markRow(piece, { status: 'FAILED', reason: why.slice(0, 500) });
    await recordRun('tiktok-upload', false, `${piece.key}: ${why}`.slice(0, 300));
  }, () => (inFlight && unconfirmedNow(inFlight) ? 77 : 124));
  // Hidden, desktop-width (Studio hides the post form's side panel below it).
  const page = await ttPage(browser);
  const ledger = readJson<Ledger>(LEDGER, {});
  const lines: string[] = [];
  let ok = 0;
  try {
    for (const [i, piece] of due.entries()) {
      // A person doesn't post three videos in the same minute.
      if (i > 0 && !dry) await page.waitForTimeout(90_000 + Math.random() * 120_000);
      try {
        inFlight = piece;
        // One piece never waits unbounded: the upload's own limit (≤ 15 min) plus the form and the confirmation.
        const pieceMin = envMinutes(process.env.TIKTOK_PIECE_DEADLINE_MIN, 30, 5);
        const r = await withDeadline(postOne(page, piece), pieceMin * 60_000, piece.key);
        inFlight = null;
        console.log(`  ✅ ${piece.key}: ${r.result}`);
        if (dry) continue;
        ok += 1;
        done[piece.key] = new Date().toISOString();
        writeFileSync(UPLOADS, JSON.stringify(done, null, 2));
        if (pending[piece.key] || readJson<Record<string, string>>(PENDING, {})[piece.key]) {
          const p = readJson<Record<string, string>>(PENDING, {});
          delete p[piece.key];
          writeFileSync(PENDING, JSON.stringify(p, null, 2));
        }
        if (ledger[piece.key]) ledger[piece.key] = { ...ledger[piece.key]!, postedAt: done[piece.key], ...(r.url ? { url: r.url } : {}) };
        await markRow(piece, { status: 'POSTED', postedAt: new Date(done[piece.key]!), reason: null, ...(r.url ? { tiktokUrl: r.url, tiktokId: r.id } : {}) });
        cleanAfterPost(piece);
        lines.push(`• ${piece.key}${r.url ? ` — ${r.url}` : ''}${piece.aigc ? ' (AI label on)' : ''}${piece.v2 ? ` · ${r.result.split('; ').slice(1).join('; ')}` : ''}`);
      } catch (e) {
        const why = (e as Error).message;
        inFlight = null;
        console.warn(`  ! ${piece.key}: ${why}`);
        lines.push(`• ⚠️ ${piece.key} not posted: ${why.slice(0, 200)}`);
        // Clicked but unconfirmed stays as it was (it may well be up); anything else failed.
        if (!dry && !readJson<Record<string, string>>(PENDING, {})[piece.key]) await markRow(piece, { status: 'FAILED', reason: why.slice(0, 500) });
        else if (!dry) await markRow(piece, { reason: `Post clicked, never confirmed: ${why.slice(0, 400)}` });
        // A step that blew its deadline may still be running on the page: close it so it cannot click later,
        // and stop — the rest stay unposted for the next slot.
        if (e instanceof DeadlineError) {
          await page.close().catch(() => {});
          break;
        }
      }
    }
  } finally {
    if (!dry) writeFileSync(LEDGER, JSON.stringify(ledger, null, 2));
    if (!dry) await page.close().catch(() => {}); // a dry run leaves the filled form open to look at
    await browser.close().catch(() => {}); // detaches; the vault Chrome keeps running
    if (!dry && due.some((x) => x.postId)) await import('../../src/lib/db').then((m) => m.db.$disconnect()).catch(() => {});
  }
  if (dry) return;
  // Clicked but never confirmed — before this run or in it: never re-posted on its own.
  const left = readJson<Record<string, string>>(PENDING, {});
  const unconfirmedKeys = pieces.filter((x) => !done[x.key] && left[x.key]);
  const unconfirmed = unconfirmedKeys.filter((x) => !waiting.has(x.key)).map((x) => unsureLine(x.key, left[x.key]!));
  // Up to 16 slots a day: a clean --spread slot stays out of #mkan until the day's last home is up.
  const quiet = flag('spread') && ok === due.length && !unconfirmed.length && later > 0;
  if (flag('notify') && !quiet) await postToMkan([`📲 *TikTok @${PAGE}* — ${ok}/${due.length} posted automatically${later ? ` (${later} more later today)` : ''}`, ...lines, ...unconfirmed, `https://www.tiktok.com/@${PAGE}`].join('\n'));
  await recordRun('tiktok-upload', ok === due.length && !unconfirmed.length, `${ok}/${due.length} posted${unconfirmed.length ? `, ${unconfirmed.length} unconfirmed` : ''}${unconfirmedKeys.length - unconfirmed.length ? `, ${unconfirmedKeys.length - unconfirmed.length} waiting for TikTok` : ''}`);
  if (unconfirmed.length) process.exitCode = 77; // needs Abdout: a retry could post it twice
  else if (ok < due.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(`\n❌ ${errorText(e)}\n`);
  process.exit(1);
});
