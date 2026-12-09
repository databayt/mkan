/**
 * The ladder, read-only (ladder-pure.ts): one tenant x home, counted once per stage.
 *
 *   pnpm exec tsx scripts/monetize/ladder.ts [--json]
 */
import { config } from 'dotenv';
config({ override: true });

import { ladderLines, ROAD, stat } from '../../src/lib/monetize/ladder-pure';

(async () => {
  const { db } = await import('../../src/lib/db');
  const { loadLadder } = await import('../../src/lib/monetize/ladder');
  const l = await loadLadder(db);
  if (process.argv.includes('--json')) console.log(JSON.stringify(l, null, 1));
  else {
    for (const w of [l.w7, l.w30]) {
      console.log(`\n${w.days} d  calls ${w.calls.gsm + w.calls.whatsapp} (gsm ${w.calls.gsm} / whatsapp ${w.calls.whatsapp})`);
      for (const s of ROAD) {
        const x = stat(w, s);
        console.log(`  ${s.padEnd(7)} ${String(x.n).padStart(4)}  conv ${x.conv == null ? '-' : Math.round(x.conv * 100) + '%'}  wait ${x.medianWaitMs == null ? '-' : Math.round(x.medianWaitMs / 60000) + ' min'}`);
      }
    }
    console.log('\nmath', JSON.stringify(l.math), '\nworst', JSON.stringify(l.worst), '\n');
    for (const x of ladderLines(l)) console.log(`• ${x.text}${x.action ? `\n  → ${x.action}` : ''}`);
  }
  await db.$disconnect();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
