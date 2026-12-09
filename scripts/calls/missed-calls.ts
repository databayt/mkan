/**
 * Missed normal-phone calls to the Mkan line → one WhatsApp message (issue #129; docs/calls.md).
 *
 *   pnpm calls:missed             queue the nudge for each missed GSM call of the last 2 h
 *   pnpm calls:missed --dry-run   print what would go, write and send nothing
 *
 * Reads the Mac's call history READ-ONLY: CallHistory.storedata (+ -wal/-shm) is copied to a temp dir first, the
 * original is never opened. The iPhone must share its calls (Settings → Phone → Calls on Other Devices). Sending is
 * the call-nudge's own path: an OutboundMessage (TENANT_ALERT, label `call-gsm:<phone>:<day>`) through sendMessages,
 * with the same localized text, the same 24 h claim (WaState `call-nudge:<phone>`) and the same skip rules.
 */
import { config } from 'dotenv';
config({ override: true, quiet: true });
process.env.PRISMA_QUIET ??= '1';

import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SYNC_WARNING, gsmLabel, missedCalls, newestCallMs, syncIsStale, verdictFor, type CallRow } from './missed-calls-pure';

const DB_DIR = join(homedir(), 'Library/Application Support/CallHistoryDB');
const DB_FILE = 'CallHistory.storedata';
const DRY = process.argv.includes('--dry-run');
const LINE_PHONE = '250780984777';

function readRows(): CallRow[] {
  const dir = mkdtempSync(join(tmpdir(), 'mkan-calls-'));
  try {
    for (const ext of ['', '-wal', '-shm']) {
      const from = join(DB_DIR, DB_FILE + ext);
      if (existsSync(from)) copyFileSync(from, join(dir, DB_FILE + ext));
    }
    const db = new DatabaseSync(join(dir, DB_FILE), { readOnly: true });
    try {
      const rows = db
        .prepare('SELECT ZDATE AS date, ZADDRESS AS address, ZANSWERED AS answered, ZORIGINATED AS originated, ZDURATION AS duration, ZSERVICE_PROVIDER AS provider FROM ZCALLRECORD')
        .all() as unknown as CallRow[];
      return rows;
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  if (!existsSync(join(DB_DIR, DB_FILE))) {
    console.error(`No call history at ${DB_DIR} — this Mac has never mirrored the iPhone's calls (or Full Disk Access is missing for the terminal).`);
    console.log(SYNC_WARNING);
    return;
  }
  let rows: CallRow[];
  try {
    rows = readRows();
  } catch (err) {
    console.error(`Could not read the call history: ${(err as Error).message} (does the terminal have Full Disk Access?)`);
    process.exit(1);
  }
  const now = Date.now();
  const newest = newestCallMs(rows);
  if (syncIsStale(newest, now)) {
    console.log(SYNC_WARNING + (newest ? ` (newest call on this Mac: ${new Date(newest).toISOString().slice(0, 10)})` : ''));
    return;
  }
  const missed = missedCalls(rows, now);
  console.log(`${rows.length} calls in history · newest ${new Date(newest!).toISOString()} · ${missed.length} missed GSM in the last 2 h`);
  if (!missed.length) return;

  const [{ db }, { testPhones }, { isPersonal }, { readState, takeLease, releaseLease }, { preferredLang }, { sendMessages }, { nudgeKey, nudgeText, CALL_NUDGE_KIND }, { kindKey }, { phoneKey, kigaliDay }] =
    await Promise.all([
      import('../../src/lib/db'),
      import('../../src/components/agent/broker-sends'),
      import('../../src/components/agent/personal'),
      import('../../src/components/agent/wa-state'),
      import('../../src/components/agent/prefer-lang'),
      import('../../src/components/agent/whatsapp'),
      import('../../src/components/agent/call-nudge-pure'),
      import('../../src/components/agent/contact-kind-pure'),
      import('../wa/outbox-pure'),
    ]);
  const { NUDGE_GAP_MS } = await import('./missed-calls-pure');
  const [tests, stopped, sent, brokerRows, posters] = await Promise.all([
    testPhones().catch(() => new Set<string>()),
    readState<string[]>('tenant-stop', []).catch(() => [] as string[]),
    readState<{ phone: string; at: string }[]>('tenant-sent', []).catch(() => []),
    db.broker.findMany({ select: { phones: true } }),
    db.listingBroker.findMany({ select: { user: { select: { phoneNumber: true } } } }),
  ]);
  const brokers = new Set([...brokerRows.flatMap((b) => b.phones), ...posters.map((p) => p.user.phoneNumber ?? '')].filter(Boolean).map(phoneKey));
  const stoppedKeys = new Set(stopped.map(phoneKey));
  const own = new Set([LINE_PHONE, ...tests]);

  let queued = 0;
  for (const call of missed) {
    const [personal, nudge, kindRow] = await Promise.all([
      isPersonal(call.phone).catch(() => false),
      db.waState.findUnique({ where: { key: nudgeKey(call.phone) }, select: { value: true } }).catch(() => null),
      db.waState.findUnique({ where: { key: kindKey(call.phone) }, select: { value: true } }).catch(() => null),
    ]);
    const until = Date.parse(String((nudge?.value as { until?: string } | null)?.until ?? ''));
    const lastSent = sent.filter((s) => phoneKey(s.phone) === call.phone).map((s) => Date.parse(s.at)).filter(Number.isFinite);
    const verdict = verdictFor(call, {
      own,
      blocked: personal || brokers.has(call.phone) || stoppedKeys.has(call.phone),
      kind: (kindRow?.value as { kind?: string } | null)?.kind ?? null,
      lastNudgeAt: Number.isFinite(until) && until > now ? until - NUDGE_GAP_MS : null,
      lastSentAt: lastSent.length ? Math.max(...lastSent) : null,
      now,
    });
    const shown = `+${call.phone.slice(0, 5)}…${call.phone.slice(-2)}`;
    if (!verdict.send) {
      console.log(`skip ${shown} (${verdict.why})`);
      continue;
    }
    const lang = await preferredLang(call.phone).catch(() => null);
    const body = nudgeText(lang, call.phone);
    const label = gsmLabel(call.phone, kigaliDay(new Date(now)));
    if (DRY) {
      console.log(`would queue ${shown} [${lang ?? 'guess'}] ${label}: ${body}`);
      continue;
    }
    const owner = await takeLease(nudgeKey(call.phone), NUDGE_GAP_MS);
    if (!owner) {
      console.log(`skip ${shown} (deduped)`);
      continue;
    }
    try {
      await sendMessages([{ kind: 'TENANT_ALERT', to: `+${call.phone}`, body, label }], 'A missed phone call → WhatsApp');
    } catch (err) {
      await releaseLease(nudgeKey(call.phone), owner).catch(() => {});
      console.error(`failed ${shown}: ${(err as Error).message}`);
      continue;
    }
    await db.waState.createMany({ data: [{ key: `call-log:gsm:${call.phone}:${call.at}`, value: { kind: CALL_NUDGE_KIND, source: 'gsm', phone: call.phone, at: new Date().toISOString(), lang: lang ?? 'guess' } as never }], skipDuplicates: true }).catch(() => {});
    await eventOnTask(db, call.phone, lang);
    queued++;
    console.log(`queued ${shown} ${label}`);
  }
  console.log(DRY ? 'dry run: nothing written' : `${queued} queued`);
  await db.$disconnect().catch(() => {});
}

/** One AgentEvent {kind:"call_nudge", payload:{source:"gsm"}} on the caller's latest chat, when there is one. Best effort. */
async function eventOnTask(db: typeof import('../../src/lib/db').db, phone: string, lang: string | null): Promise<void> {
  try {
    const task = await db.agentTask.findFirst({ where: { profile: { waPhone: `+${phone}` } }, orderBy: { updatedAt: 'desc' }, select: { id: true } });
    if (!task) return;
    const last = await db.agentEvent.aggregate({ where: { taskId: task.id }, _max: { seq: true } });
    await db.agentEvent.create({ data: { taskId: task.id, seq: (last._max.seq ?? 0) + 1, kind: 'call_nudge', status: 'done', payload: { source: 'gsm', lang } } });
  } catch {
    /* the WaState row is the record */
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
