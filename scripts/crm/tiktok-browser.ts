/**
 * The TikTok jobs' own browser — one door for every script that drives tiktok.com.
 *
 * Until 2026-11-30 the jobs drove the session vault (Chrome :9222), which is also Abdout's own browser
 * and holds two profiles. `browser.contexts()[0]` is whichever profile he used last, so on 11-23 the
 * jobs slid from the logged-in "databayt" profile into "Your Chrome" and read "logged out — scan the
 * QR" for a week; and their `context.newPage()` put tabs in front of him. Now they drive a Chrome of
 * their own (kun .claude/bin/chrome-tiktok-run.sh, launchd com.databayt.tiktok-chrome): one profile,
 * headless, port 9223. Nobody uses it by hand, so it cannot change profile or show a window.
 *
 * Every TikTok script: `const { browser, context } = await openTikTok()` → `ttPage(browser)` →
 * `requireLogin(context, '<job>')` before anything that needs the account. A logged-out profile is
 * read from the cookie jar (no navigation, no /login storm), posts ONE line to #mkan per 12 h and
 * the caller exits 77 ("needs Abdout", nothing re-fires). The fix is `pnpm tt:login`.
 *
 * Env: TIKTOK_CDP (legacy TIKTOK_UPLOAD_CDP / TIKTOK_INBOX_CDP / TIKTOK_CDP_URL), default
 * http://127.0.0.1:9223. The vault (:9222) is refused: that is a person's browser.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { staleTabs, withTab, withoutTabs, type TabEntry } from './tiktok-guard-pure';

export const TT_CDP =
  [process.env.TIKTOK_CDP, process.env.TIKTOK_UPLOAD_CDP, process.env.TIKTOK_INBOX_CDP, process.env.TIKTOK_CDP_URL]
    .map((v) => (v ?? '').trim())
    .find(Boolean) || 'http://127.0.0.1:9223';
export const TT_JOB = 'com.databayt.tiktok-chrome';
const RUNNER = join(homedir(), '.claude', 'bin', 'chrome-tiktok-run.sh');
const ALERT_STATE = join(homedir(), '.claude', 'state', 'tiktok-login.json');
const ALERT_EVERY_MS = 12 * 60 * 60 * 1000;

/** The vault is a person's browser; TikTok jobs never attach to it. */
export function isVault(url: string): boolean {
  return /:9222(\/|$)/.test(url);
}

export async function cdpUp(url = TT_CDP): Promise<boolean> {
  try {
    return (await fetch(`${url}/json/version`, { signal: AbortSignal.timeout(2_000) })).ok;
  } catch {
    return false;
  }
}

/** Wake the TikTok Chrome when it is down; true once its CDP port answers. Headless: waking it shows nothing. */
export async function wakeTikTokChrome(waitMs = 60_000): Promise<boolean> {
  if (await cdpUp()) return true;
  try {
    execFileSync('launchctl', ['kickstart', `gui/${process.getuid?.() ?? 501}/${TT_JOB}`], { stdio: 'ignore', timeout: 15_000 });
  } catch {
    // Agent not installed yet: start the runner itself (headless — no window either way).
    if (existsSync(RUNNER)) spawn('bash', [RUNNER], { stdio: 'ignore', detached: true }).unref();
  }
  for (const end = Date.now() + waitMs; Date.now() < end; ) {
    if (await cdpUp()) return true;
    await new Promise((r) => setTimeout(r, 2_000));
  }
  return false;
}

export async function openTikTok(): Promise<{ browser: Browser; context: BrowserContext }> {
  if (isVault(TT_CDP)) throw new Error(`${TT_CDP} is the session vault — TikTok jobs run in their own Chrome (:9223)`);
  if (!(await wakeTikTokChrome())) {
    throw new Error(`the TikTok Chrome did not come up on ${TT_CDP} — run: bash ~/.claude/bin/chrome-tiktok-agent.sh install`);
  }
  const browser = await chromium.connectOverCDP(TT_CDP, { timeout: 30_000 });
  const context = browser.contexts()[0];
  if (!context) throw new Error(`no browser context on ${TT_CDP}`);
  return { browser, context };
}

/**
 * The Playwright page of one CDP target, or null when it has not shown up in `waitMs`.
 */
async function pageOfTarget(context: BrowserContext, targetId: string, waitMs = 8_000): Promise<Page | null> {
  const others = new Set<Page>();
  for (const end = Date.now() + waitMs; Date.now() < end; ) {
    for (const p of context.pages()) {
      if (others.has(p)) continue;
      try {
        const s = await context.newCDPSession(p);
        const { targetInfo } = await s.send('Target.getTargetInfo');
        await s.detach().catch(() => {});
        if (targetInfo.targetId === targetId) return p;
        others.add(p);
      } catch {
        /* closing, or not ready: looked at again on the next round */
      }
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}

/**
 * A page nobody sees. In the headless Chrome every page is invisible; in the hidden-headed escape hatch
 * (TIKTOK_CHROME_MODE=hidden) a HIDDEN target keeps it out of the tab strip and takes no focus. Focus
 * emulation makes the page believe it is visible, so it renders and its timers run.
 *
 * The page is the one THIS call created, found by its target id. Several jobs share this Chrome and
 * each sees the others' new pages: taking "the next page that appears" gave the upload the inbox
 * pass's page when both started on the same cron minute, and it closed under the upload when the
 * pass ended (12-11: six upload slots lost to "Target page … has been closed"). On Chrome 158 the
 * hidden target never shows up as a page, so after its 8 s every job takes the background one.
 */
export async function ttPage(browser: Browser, { width = 1440, height = 900 } = {}): Promise<Page> {
  const context = browser.contexts()[0]!;
  let page: Page | null = null;
  let own: string | null = null;
  const cdp = await browser.newBrowserCDPSession();
  for (const params of [{ url: 'about:blank', hidden: true }, { url: 'about:blank', background: true }]) {
    try {
      const { targetId } = (await cdp.send('Target.createTarget', params as never)) as { targetId: string };
      page = await pageOfTarget(context, targetId);
      if (page) {
        own = targetId;
        break;
      }
      await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
    } catch {
      page = null;
    }
  }
  if (!page) {
    page = await context.newPage();
    try {
      const s = await context.newCDPSession(page);
      own = ((await s.send('Target.getTargetInfo')) as { targetInfo: { targetId: string } }).targetInfo.targetId;
      await s.detach().catch(() => {});
    } catch {
      /* an unregistered tab is closed by its own page.close() only */
    }
  }
  if (own) registerTab(browser, page, own);
  await page.setViewportSize({ width, height });
  try {
    const s = await context.newCDPSession(page);
    await s.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  } catch {
    /* rendering still works without it */
  }
  return page;
}

/** Logged in = a live `sessionid` cookie for tiktok.com. Read from the jar: no page, no /login redirect. */
export async function loginState(context: BrowserContext): Promise<'in' | 'out'> {
  const now = Date.now() / 1000;
  const jar = await context.cookies('https://www.tiktok.com');
  return jar.some((c) => c.name === 'sessionid' && c.value && (c.expires === -1 || c.expires > now)) ? 'in' : 'out';
}

/**
 * The preflight. True when the account is signed in. When it is not, one line to #mkan at most every
 * 12 h (state in ~/.claude/state/tiktok-login.json), and false: the caller stops and exits 77.
 */
export async function requireLogin(context: BrowserContext, job: string): Promise<boolean> {
  if ((await loginState(context)) === 'in') return true;
  console.warn(`  ! ${job}: the TikTok Chrome is logged out — run: cd ~/mkan && pnpm tt:login`);
  const state = existsSync(ALERT_STATE) ? (JSON.parse(readFileSync(ALERT_STATE, 'utf8')) as { alertedAt?: string }) : {};
  if (!state.alertedAt || Date.now() - Date.parse(state.alertedAt) > ALERT_EVERY_MS) {
    try {
      const { postToMkan } = await import('./notify');
      await postToMkan(`📲 *TikTok* — the posting Chrome is logged out of @mkan.rw, so ${job} stopped. On the Mac: \`cd ~/mkan && pnpm tt:login\` (a QR opens; scan it with the TikTok app).`);
    } catch {
      /* the console line stands */
    }
    mkdirSync(dirname(ALERT_STATE), { recursive: true });
    writeFileSync(ALERT_STATE, JSON.stringify({ alertedAt: new Date().toISOString(), job }, null, 2));
  }
  return false;
}

/** Clear the alert stamp once signed in again, so the next logout alerts at once. */
export function clearLoginAlert(): void {
  if (existsSync(ALERT_STATE)) writeFileSync(ALERT_STATE, JSON.stringify({ clearedAt: new Date().toISOString() }, null, 2));
}

// ── tab ownership ───────────────────────────────────────────────────────────────────────────────
// Each job closes only the tabs it opened. A tab is recorded (target id + pid) when ttPage makes it, so
// (1) a TERM closes this process's own tabs before it exits (exit 143 used to leave the form open),
// and (2) a job that finds tabs whose opener is dead can sweep them — never a live job's tab (the
// upload used to close every Studio upload page it found, which could be another job's).
const TABS = join(__dirname, '.data', 'tiktok', 'tabs.json');
const ownTabs = new Map<string, Browser>();
let signalsOn = false;

function readTabs(): TabEntry[] {
  try {
    const raw = JSON.parse(readFileSync(TABS, 'utf8')) as unknown;
    return Array.isArray(raw) ? (raw as TabEntry[]).filter((e) => e && typeof e.targetId === 'string' && Number.isFinite(e.pid) && Number.isFinite(e.at)) : [];
  } catch {
    return [];
  }
}

/** Read-modify-write through a rename, so two jobs never read a half-written file. A lost race only delays a sweep. */
function writeTabs(next: TabEntry[]): void {
  try {
    mkdirSync(dirname(TABS), { recursive: true });
    const tmp = `${TABS}.${process.pid}`;
    writeFileSync(tmp, JSON.stringify(next));
    renameSync(tmp, TABS);
  } catch {
    /* the registry is a safety net, never a reason to stop a job */
  }
}

function registerTab(browser: Browser, page: Page, targetId: string): void {
  ownTabs.set(targetId, browser);
  writeTabs(withTab(readTabs(), { targetId, pid: process.pid, at: Date.now() }));
  page.once('close', () => {
    ownTabs.delete(targetId);
    writeTabs(withoutTabs(readTabs(), [targetId]));
  });
  if (!signalsOn) {
    signalsOn = true;
    for (const [sig, code] of [['SIGTERM', 143], ['SIGINT', 130], ['SIGHUP', 129]] as const) {
      process.once(sig, () => {
        console.error(`  ! ${sig}: closing this job's own tab(s) before exit`);
        void closeOwnTabs().finally(() => process.exit(code));
      });
    }
  }
}

async function closeTarget(browser: Browser, targetId: string): Promise<void> {
  try {
    const cdp = await browser.newBrowserCDPSession();
    await cdp.send('Target.closeTarget', { targetId });
    await cdp.detach().catch(() => {});
  } catch {
    /* already gone, or the Chrome is */
  }
}

/** Close every tab this process opened (bounded: 4 s), and take them off the registry. */
export async function closeOwnTabs(): Promise<void> {
  const mine = [...ownTabs.entries()];
  ownTabs.clear();
  await Promise.race([Promise.all(mine.map(([id, b]) => closeTarget(b, id))), new Promise((r) => setTimeout(r, 4_000))]);
  writeTabs(withoutTabs(readTabs(), mine.map(([id]) => id)));
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/** Close the tabs whose opener is gone (or older than 3 h). Returns how many. A live job's tab is never touched. */
export async function closeStaleTabs(browser: Browser): Promise<number> {
  const all = readTabs();
  const stale = staleTabs(all, (pid) => pid === process.pid || alive(pid), Date.now(), 3 * 3_600_000);
  for (const e of stale) await closeTarget(browser, e.targetId);
  if (stale.length) writeTabs(withoutTabs(readTabs(), stale.map((e) => e.targetId)));
  return stale.length;
}

/**
 * A wall-clock cap on a whole job: when it passes, `onExpire` records why (bounded: 10 s), the job's own
 * tabs close, and the process exits with `code` — a clean non-zero exit instead of a kill from outside.
 * The timer does not keep a finished job alive.
 */
export function armDeadline(job: string, ms: number, onExpire?: (why: string) => Promise<void> | void, code: number | (() => number) = 124): void {
  const timer = setTimeout(() => {
    const why = `${job} ran past its ${Math.round(ms / 60_000)}-minute limit — stopped`;
    console.error(`\n❌ ${why}`);
    void Promise.race([Promise.resolve(onExpire?.(why)).catch(() => {}), new Promise((r) => setTimeout(r, 10_000))])
      .then(() => closeOwnTabs())
      .finally(() => process.exit(typeof code === 'function' ? code() : code));
  }, ms);
  timer.unref();
}
