// Can a Playwright client attach to a Chrome over CDP? Exit 0 yes, 1 no. lane.sh tiktok_ready
// points it at the TikTok Chrome (:9223) with TIKTOK_CDP_URL. A Chrome can answer HTTP and still
// hang every attach (11-05: a Gemini-in-Chrome panel target stalled it).
// The Maps lane does not use Playwright; its check is vault-tab-check.ts.
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../package.json', import.meta.url));
const { chromium } = require('playwright');
const url = process.env.TIKTOK_CDP_URL ?? 'http://127.0.0.1:9222';
try {
  const b = await chromium.connectOverCDP(url, { timeout: Number(process.env.VAULT_CHECK_MS ?? 25_000) });
  await b.close().catch(() => {});
  process.exit(0);
} catch (e) {
  console.error(`vault-check: ${String(e?.message ?? e).split('\n')[0]}`);
  process.exit(1);
}
