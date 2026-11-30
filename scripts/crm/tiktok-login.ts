/**
 * Sign the TikTok Chrome (:9223, see tiktok-browser.ts) in to @mkan.rw — without ever opening a browser window.
 *
 *   pnpm tt:login                 # a QR opens in Preview: scan it with the TikTok app (Profile → ☰ → scan)
 *   pnpm tt:login --from-vault    # copy the tiktok.com cookies from the session vault's signed-in profile (no QR)
 *   pnpm tt:login --status        # in / out, nothing else
 *
 * --from-vault only READS the vault (:9222): it attaches, reads the cookie jar of each profile, opens no page.
 * Either way the result is checked by loading TikTok Studio in the headless Chrome.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium, type BrowserContext } from 'playwright';
import { clearLoginAlert, loginState, openTikTok, ttPage } from './tiktok-browser';

const VAULT = 'http://127.0.0.1:9222';
const STUDIO = 'https://www.tiktok.com/tiktokstudio/upload?lang=en';
const QR_PNG = join(homedir(), '.claude', 'state', 'tiktok-qr.png');
const flag = (n: string) => process.argv.includes(`--${n}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function studioLoads(context: BrowserContext, browser: Awaited<ReturnType<typeof openTikTok>>['browser']): Promise<boolean> {
  const page = await ttPage(browser);
  try {
    await page.goto(STUDIO, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForTimeout(6_000);
    return !/\/login/.test(page.url());
  } finally {
    await page.close().catch(() => {});
  }
}

async function fromVault(context: BrowserContext): Promise<number> {
  const vault = await chromium.connectOverCDP(VAULT, { timeout: 20_000 });
  try {
    const now = Date.now() / 1000;
    for (const ctx of vault.contexts()) {
      const jar = (await ctx.cookies()).filter((c) => /(^|\.)tiktok\.com$/.test(c.domain.replace(/^\./, '')) || c.domain.endsWith('.tiktok.com'));
      if (!jar.some((c) => c.name === 'sessionid' && c.value && (c.expires === -1 || c.expires > now))) continue;
      await context.addCookies(jar);
      return jar.length;
    }
    return 0;
  } finally {
    await vault.close().catch(() => {}); // detaches; the vault keeps running untouched
  }
}

async function byQr(context: BrowserContext, browser: Awaited<ReturnType<typeof openTikTok>>['browser']): Promise<boolean> {
  const page = await ttPage(browser);
  mkdirSync(join(homedir(), '.claude', 'state'), { recursive: true });
  let opened = false;
  try {
    for (const end = Date.now() + 6 * 60_000; Date.now() < end; ) {
      if (!/login\/qrcode/.test(page.url())) {
        await page.goto('https://www.tiktok.com/login/qrcode', { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await page.waitForTimeout(4_000);
      }
      const qr = page.locator('canvas, img[alt*="qr" i], [data-e2e*="qr" i] img').first();
      if (await qr.isVisible().catch(() => false)) await qr.screenshot({ path: QR_PNG }).catch(() => page.screenshot({ path: QR_PNG }));
      else await page.screenshot({ path: QR_PNG });
      if (!opened) {
        // The one moment a person must act: show the code (Preview, not a browser).
        spawn('open', ['-a', 'Preview', QR_PNG], { stdio: 'ignore', detached: true }).unref();
        console.log(`Scan the QR with the TikTok app on the @mkan.rw phone (${QR_PNG})`);
        opened = true;
      }
      for (let i = 0; i < 6; i++) {
        await sleep(5_000);
        if ((await loginState(context)) === 'in') return true;
      }
      // The code expires after a while: refresh the page, the next lap re-shoots it.
      if (await page.getByText(/expired|refresh/i).first().isVisible().catch(() => false)) await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    }
    return false;
  } finally {
    await page.close().catch(() => {});
    try {
      execFileSync('osascript', ['-e', 'tell application "Preview" to close (every window whose name contains "tiktok-qr")'], { stdio: 'ignore', timeout: 5_000 });
    } catch {
      /* Preview may not be open */
    }
  }
}

async function main(): Promise<void> {
  const { browser, context } = await openTikTok();
  try {
    if (flag('status')) return void console.log(`TikTok Chrome: ${await loginState(context)}`);
    if ((await loginState(context)) === 'in' && !flag('force')) {
      const ok = await studioLoads(context, browser);
      console.log(ok ? 'already signed in — Studio loads' : 'a session cookie is there but Studio sends it to /login — run with --force');
      if (ok) clearLoginAlert();
      return;
    }
    if (flag('from-vault')) {
      const n = await fromVault(context);
      if (!n) throw new Error('no signed-in tiktok.com profile in the vault — run pnpm tt:login (QR) instead');
      console.log(`copied ${n} tiktok.com cookies from the vault`);
    } else if (!(await byQr(context, browser))) {
      throw new Error('no scan within 6 minutes — run pnpm tt:login again');
    }
    if (!(await studioLoads(context, browser))) throw new Error('signed in, but Studio still redirects to /login');
    clearLoginAlert();
    console.log('✅ TikTok Chrome signed in — Studio loads');
  } finally {
    await browser.close().catch(() => {}); // detaches; the TikTok Chrome keeps running
  }
}

main().catch((e) => {
  console.error(`✗ ${(e as Error).message}`);
  process.exit(1);
});
