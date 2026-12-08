/**
 * Can the Maps lane work in the session-vault Chrome (:9222)? Exit 0 yes, 1 no.
 *
 * It does exactly what `crm:agencies` does through `cdp-session.ts` — open its
 * own tab, evaluate in it, close it — and nothing else. The gate used to be
 * `vault-check.mjs`, a Playwright browser-wide attach the lane never makes:
 * 12-05 → 12-07 that attach was refused ("Browser context management is not
 * supported") and the Maps run was skipped three days in a row.
 */
import { createCdpSession } from './cdp-session';

const port = Number(process.env.MAPS_CDP_PORT ?? '9222');
const timeoutMs = Number(process.env.VAULT_CHECK_MS ?? 25_000);

const fail = (why: string): never => {
  console.error(`vault-tab-check: ${why.split('\n')[0]}`);
  process.exit(1);
};

async function main(): Promise<void> {
  setTimeout(() => fail(`no answer from :${port} in ${timeoutMs} ms`), timeoutMs);
  const session = await createCdpSession(port);
  const answer = await session.evaluate<number>('1 + 1');
  await session.close();
  if (answer !== 2) fail(`the tab on :${port} did not evaluate`);
  process.exit(0);
}

main().catch((e: unknown) => fail(e instanceof Error ? e.message : String(e)));
