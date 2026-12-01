/**
 * pnpm listings:gate [--apply] [--source=AIRBNB|TIKTOK|WEB|…] — the trust gate run over every home
 * (src/lib/listing-gate-pure.ts; Abdout, 2026-11-15). Dry by default; `--apply` publishes and hides.
 * The logic is `runGate` in ./listings-gate-run.ts, which the TikTok sweep also calls after each intake
 * (tiktok.ts `run`, and again after `tt:web` in hermes/tiktok-sweep.sh).
 */
import { config } from 'dotenv';
import { join } from 'node:path';

config({ path: join(process.cwd(), '.env'), quiet: true });

const APPLY = process.argv.includes('--apply');
const only = process.argv.find((a) => a.startsWith('--source='))?.slice(9).toUpperCase() || null;

async function main(): Promise<void> {
  const { runGate } = await import('./listings-gate-run');
  const r = await runGate({ apply: APPLY, source: only });
  if (!APPLY) return;
  try {
    const { recordRun } = await import('./notify');
    await recordRun('listings:gate', true, `${r.publish} published, ${r.hide} hidden, ${r.publicAfter} public`);
  } catch {
    /* the run record is a nicety */
  }
}

main()
  .then(async () => (await import('../../src/lib/db')).db.$disconnect())
  .catch((e) => {
    console.error(`\n❌ ${(e as Error).message}\n`);
    process.exit(1);
  });
