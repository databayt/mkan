/**
 * `pnpm tt:reask` — the homes held from the TikTok page for want of a fresh broker yes, ordered by what real
 * tenants ask for (tiktok-reask-pure.ts). Without --send it only counts and lists: nothing is written or sent.
 * `--send --max=<brokers>` is what Abdout's one-tap yes runs (src/lib/monetize/actions.ts `tiktok.reask`).
 *
 * A send keeps every gate an ask has: broker sends `gated`, no opt-out or DO_NOT_CONTACT, no rested or silent
 * broker, the 14-day gap per home, one message a broker a day, and the outbox's quiet hours and caps. It never
 * uses a tenant pick's re-ask, and it is never chased: no nudge or hand-on without a tenant waiting.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

import { refOf, sourcePostedAt, type PostRow } from './tiktok-post-pure';
import { demandFor, groupAsks, rankHeld, wantOf, type Askable, type HeldHome, type Want } from './tiktok-reask-pure';
import { refuseUnattended } from '../unattended';

/** How far back a tenant's ask still counts as demand. */
const DEMAND_DAYS = 45;
export const MAX_REASK_BROKERS = 10;

type Held = HeldHome & { ref: string };
const toHeld = (r: PostRow): Held => ({ id: r.id, ref: refOf(r), bedrooms: r.bedrooms, priceMonth: r.priceMonth, area: r.area, district: r.district, postedAt: sourcePostedAt(r) });

/** What real people (never the team or a test number) asked for lately. */
async function realWants(): Promise<Want[]> {
  const { db } = await import('../../src/lib/db');
  const { REAL_PERSON } = await import('../../src/lib/monetize/team');
  const since = new Date(Date.now() - DEMAND_DAYS * 86_400_000);
  const rows = await db.$queryRaw<{ requirements: unknown }[]>`
    SELECT t."requirements" FROM "AgentTask" t
    LEFT JOIN "AgentProfile" p ON p.id = t."profileId"
    WHERE t."createdAt" >= ${since} AND t."requirements" IS NOT NULL AND ${REAL_PERSON}`;
  return rows.map((r) => wantOf(r.requirements)).filter((w): w is Want => w !== null);
}

/** The held homes whose broker may be asked now, best first, one broker per home (broker.ts pickBroker, no tenant pick). */
async function askableNow(ranked: Held[]): Promise<Askable<Held>[]> {
  const { db } = await import('../../src/lib/db');
  const { brokersFor, newestPerBroker, pickBroker } = await import('../../src/components/agent/broker');
  const { REASK_GAP_DAYS } = await import('../../src/components/agent/broker-gate');
  const { testPhones } = await import('../../src/components/agent/broker-sends');
  const { phoneKey, startOfKigaliDay } = await import('../wa/outbox-pure');
  const ids = ranked.map((h) => h.id);
  const [brokers, recentRows, tests, busyRows] = await Promise.all([
    brokersFor(ids),
    db.brokerRequest.findMany({
      where: { listingId: { in: ids }, createdAt: { gte: new Date(Date.now() - REASK_GAP_DAYS * 86_400_000) } },
      select: { id: true, listingId: true, brokerUserId: true, status: true, expiresAt: true, taskId: true, createdAt: true, channel: true },
    }),
    testPhones(),
    db.outboundMessage.findMany({
      where: { kind: { in: ['BROKER_REQUEST', 'BROKER_ASK'] }, OR: [{ status: 'QUEUED' }, { status: 'SENT', sentAt: { gte: startOfKigaliDay(new Date()) } }] },
      select: { to: true },
    }),
  ]);
  const recent = newestPerBroker(recentRows);
  const busy = new Set(busyRows.map((m) => phoneKey(m.to)));
  const out: Askable<Held>[] = [];
  for (const home of ranked) {
    const pick = pickBroker(brokers.get(home.id) ?? [], recent, Date.now());
    if (!pick || !('ask' in pick)) continue;
    const phone = pick.ask.user.phoneNumber!;
    if (busy.has(phoneKey(phone)) || tests.has(phone.replace(/\D/g, ''))) continue;
    out.push({ home, brokerUserId: pick.ask.userId, phone });
  }
  return out;
}

/**
 * The code that answers a broker runs on the deployed app (the outbox rewords an ask, the inbox thanks them).
 * Until it carries the re-ask wording, a send would claim a client who does not exist.
 */
async function assertDeployed(): Promise<void> {
  const live = ((await (await fetch('https://mkan.rw/api/health', { signal: AbortSignal.timeout(15_000) })).json()) as { build?: string }).build;
  const added = execFileSync('git', ['log', '--format=%H', '--reverse', '-S', 'export function reaskMessage', '--', 'src/components/agent/broker-message.ts'], { encoding: 'utf8' }).split('\n')[0];
  if (!live || !added) throw new Error('cannot tell whether the live app has the re-ask wording');
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', added, live], { stdio: 'ignore' });
  } catch {
    throw new Error(`deploy main first: the live app (${live}) does not have the re-ask wording yet`);
  }
}

export async function reask(heldRows: PostRow[], opts: { send: boolean; max: number }): Promise<void> {
  const max = Math.min(Math.max(1, Math.trunc(opts.max) || 1), MAX_REASK_BROKERS);
  if (opts.send) {
    refuseUnattended('asking brokers whether their homes are still free');
    const { brokerSendMode } = await import('../../src/components/agent/broker-sends');
    if ((await brokerSendMode()) !== 'gated') throw new Error('broker sends are off (pnpm wa:brokers status)');
    // The deployed app drains the outbox; without this a Mac-side send becomes a manual #mkan card (as scripts/wa/replay-answers.ts).
    process.env.MKAN_WA_OUTBOX = '1';
    await assertDeployed();
  }
  const wants = await realWants();
  const ranked = rankHeld(heldRows.map(toHeld), wants);
  const askable = await askableNow(ranked);
  const groups = groupAsks(askable, max);
  console.log(`held for a fresh broker yes: ${ranked.length} · askable now: ${askable.length} homes from ${new Set(askable.map((a) => a.phone.replace(/\D/g, ''))).size} brokers · real tenant asks counted: ${wants.length}`);
  console.log(`this batch: ${groups.reduce((n, g) => n + g.homes.length, 0)} homes, ${groups.length} brokers`);
  for (const g of groups) console.log(`  …${g.phone.slice(-3)}  ${g.homes.map((h) => `${h.ref} (${demandFor(h, wants)} asks)`).join(', ')}`);
  if (!opts.send) return console.log('nothing sent (add --send, which only Abdout\'s yes does)');

  const { db } = await import('../../src/lib/db');
  const { hashToken, REQUEST_TTL_HOURS } = await import('../../src/components/agent/broker');
  const { reaskMessage } = await import('../../src/components/agent/broker-message');
  const { askLinkFor } = await import('../../src/components/agent/home-path');
  const { sendToBroker } = await import('../../src/components/agent/whatsapp');
  let sent = 0;
  for (const g of groups) {
    const created = await db.brokerRequest.createManyAndReturn({
      data: g.homes.map((h) => ({
        tokenHash: hashToken(randomBytes(18).toString('base64url')),
        listingId: h.id,
        brokerUserId: g.brokerUserId,
        need: { reask: true },
        expiresAt: new Date(Date.now() + REQUEST_TTL_HOURS * 3_600_000),
      })),
      select: { id: true },
    });
    const ids = created.map((c) => c.id);
    // The outbox words it again at send time, in the broker's language (broker.ts askBodyNow).
    const body = reaskMessage(g.homes.map((h) => ({ title: h.ref, link: askLinkFor(h.id) })), { introduce: true });
    const channel = await sendToBroker(g.phone, body, `reask:…${g.phone.slice(-3)}`, ids);
    await db.brokerRequest.updateMany({ where: { id: { in: ids } }, data: { channel, sentAt: null } });
    sent += 1;
  }
  console.log(`queued ${sent} message(s)`);
}
