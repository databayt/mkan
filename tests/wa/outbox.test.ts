/**
 * The Mac sender's outbox policy, driven by a fake clock. Numbers are made up
 * (+250 700 000 0xx) — the repo is public.
 */
import { describe, expect, it } from 'vitest';
import {
  type OutboxRow,
  brokerRest,
  dailyCap,
  inSendWindow,
  isOptOut,
  isSubscriberLine,
  ALERT_LABEL,
  kigaliDay,
  messageText,
  reminderLabel,
  brokerReminderLabel,
  planOutbox,
  randomGapMs,
  recipientKey,
  senderPhone,
  startOfKigaliDay,
} from '../../scripts/wa/outbox-pure';

/** A Kigali wall-clock time (UTC+2) as the UTC instant it is. */
const kigali = (iso: string) => new Date(`${iso}+02:00`);

let n = 0;
const row = (over: Partial<OutboxRow> = {}): OutboxRow => {
  n += 1;
  return { id: `m${n}`, kind: 'BROKER_ASK', to: `+25070000000${n % 10}`, brokerId: `b${n}`, createdAt: kigali('2026-10-21T07:00:00'), ...over };
};

const base = (rows: OutboxRow[], over: Partial<Parameters<typeof planOutbox>[0]> = {}) =>
  planOutbox({ now: kigali('2026-10-21T10:00:00'), rows, sentToday: 0, lastSentAt: new Map(), optedOutBrokers: new Set(), cap: 40, ...over });

describe('wa outbox — Kigali clock', () => {
  it('opens at 08:00 and closes at 20:00 Kigali time', () => {
    expect(inSendWindow(kigali('2026-10-21T07:59:59'))).toBe(false);
    expect(inSendWindow(kigali('2026-10-21T08:00:00'))).toBe(true);
    expect(inSendWindow(kigali('2026-10-21T19:59:59'))).toBe(true);
    expect(inSendWindow(kigali('2026-10-21T20:00:00'))).toBe(false);
    // 06:30 UTC is 08:30 in Kigali.
    expect(inSendWindow(new Date('2026-10-21T06:30:00Z'))).toBe(true);
  });

  it('starts the day at Kigali midnight, not UTC midnight', () => {
    expect(startOfKigaliDay(kigali('2026-10-21T01:00:00')).toISOString()).toBe('2026-10-20T22:00:00.000Z');
    expect(kigaliDay(new Date('2026-10-20T22:30:00Z'))).toBe('2026-10-21');
    expect(kigaliDay(new Date('2026-10-20T21:59:00Z'))).toBe('2026-10-20');
  });

  it('waits 20–60 s between sends', () => {
    expect(randomGapMs(() => 0)).toBe(20_000);
    expect(randomGapMs(() => 0.999999)).toBe(60_000);
    for (let i = 0; i < 200; i++) {
      const g = randomGapMs();
      expect(g).toBeGreaterThanOrEqual(20_000);
      expect(g).toBeLessThanOrEqual(60_000);
    }
  });

  it('reads the cap from MKAN_WA_DAILY_CAP, 40 by default', () => {
    expect(dailyCap(undefined)).toBe(40);
    expect(dailyCap('80')).toBe(80);
    expect(dailyCap('nonsense')).toBe(40);
    expect(dailyCap('0')).toBe(40);
  });
});

describe('wa outbox — plan', () => {
  it('holds everything outside 08:00–20:00', () => {
    const rows = [row(), row({ kind: 'TENANT_ALERT', brokerId: null })];
    const plan = base(rows, { now: kigali('2026-10-21T21:15:00') });
    expect(plan.send).toEqual([]);
    expect(plan.hold.map((h) => h.reason)).toEqual(['quiet-hours', 'quiet-hours']);
  });

  it('sends oldest first up to the daily cap, counting what already went today', () => {
    // 13 left of 40, and the last 10 are kept for tenant alerts (ALERT_RESERVE): 3 broker asks go.
    const rows = Array.from({ length: 6 }, () => row());
    const plan = base(rows, { sentToday: 27, cap: 40 });
    expect(plan.send.map((r) => r.id)).toEqual(rows.slice(0, 3).map((r) => r.id));
    expect(plan.hold.every((h) => h.reason === 'daily-cap')).toBe(true);
    expect(base(rows, { sentToday: 40, cap: 40 }).send).toEqual([]);
  });

  it('keeps the last slots of the cap for tenant alerts: broker asks stop short, an alert still goes (2026-11-08)', () => {
    const asks = Array.from({ length: 5 }, (_, i) => row({ brokerId: `r${i}`, to: `+25070000011${i}` }));
    const alert = row({ kind: 'TENANT_ALERT', brokerId: null, to: '+250700000099' });
    const plan = base([...asks, alert], { cap: 40, sentToday: 31 });
    expect(plan.send).toEqual([alert]);
    expect(plan.hold.filter((h) => h.reason === 'daily-cap')).toHaveLength(5);
    // The total still holds: at the cap even an alert waits.
    expect(base([alert], { cap: 40, sentToday: 40 }).send).toEqual([]);
  });

  it('sends one message per broker number per Kigali day, whatever kind of ask', () => {
    const a1 = row({ brokerId: 'A', to: '+250700000011' });
    const a2 = row({ brokerId: null, kind: 'BROKER_REQUEST', to: '+250700000011' });
    const b1 = row({ brokerId: 'B', to: '+250700000012' });
    const plan = base([a1, a2, b1]);
    expect(plan.send.map((r) => r.id)).toEqual([a1.id, b1.id]);
    expect(plan.hold).toEqual([{ row: a2, reason: 'broker-today' }]);
  });

  it('remembers numbers sent to earlier today, and forgets yesterday', () => {
    const r = row({ brokerId: 'A', to: '+250700000013' });
    const today = base([r], { lastSentAt: new Map([[recipientKey(r), kigali('2026-10-21T08:30:00')]]) });
    expect(today.hold).toEqual([{ row: r, reason: 'broker-today' }]);
    const yesterday = base([r], { lastSentAt: new Map([[recipientKey(r), kigali('2026-10-20T19:30:00')]]) });
    expect(yesterday.send).toEqual([r]);
  });

  it('skips a broker ask that waited too long, never a tenant alert', () => {
    const old = row({ createdAt: kigali('2026-10-20T15:00:00') });
    const alert = row({ kind: 'TENANT_ALERT', brokerId: null, createdAt: kigali('2026-10-20T15:00:00') });
    const plan = base([old, alert]);
    expect(plan.skip).toEqual([{ row: old, reason: 'stale' }]);
    expect(plan.send).toEqual([alert]);
  });

  it('skips every broker row while broker sends are off; tenant alerts still go', () => {
    const ask = row();
    const alert = row({ kind: 'TENANT_ALERT', brokerId: null });
    const plan = base([ask, alert], { brokerSendsOff: true });
    expect(plan.skip).toEqual([{ row: ask, reason: 'sends-off' }]);
    expect(plan.send).toEqual([alert]);
  });

  it('holds an ask for a broker who is resting', () => {
    const r = row({ to: '+250700000014' });
    const plan = base([r], { resting: new Map([['250700000014', 'broker-resting']]) });
    expect(plan.hold).toEqual([{ row: r, reason: 'broker-resting' }]);
  });

  // 2026-11-12: a real tenant's pick of a home whose broker was resting never reached the broker.
  it("sends a tenant's own pick to a resting broker, but still only one message a day", () => {
    const to = '+250700000014';
    const pick = row({ to, label: 'pick:@kigali.homes' });
    const resting = new Map([['250700000014', 'broker-resting' as const]]);
    expect(base([pick], { resting }).send).toEqual([pick]);
    expect(base([pick], { resting: new Map([['250700000014', 'broker-week' as const]]) }).send).toEqual([pick]);
    const today = base([pick], { resting, lastSentAt: new Map([[recipientKey(pick), kigali('2026-10-21T08:30:00')]]) });
    expect(today.hold).toEqual([{ row: pick, reason: 'broker-today' }]);
    // An opt-out still holds, whatever the label.
    expect(base([pick], { resting, optedOutPhones: new Set(['250700000014']) }).skip).toEqual([{ row: pick, reason: 'opted-out' }]);
  });

  it('caps a row without a broker by its number', () => {
    const x1 = row({ brokerId: null, kind: 'BROKER_REQUEST', to: '+250 700 000 077' });
    const x2 = row({ brokerId: null, kind: 'BROKER_REQUEST', to: '250700000077' });
    expect(recipientKey(x1)).toBe(recipientKey(x2));
    expect(base([x1, x2]).send).toEqual([x1]);
  });

  it('lets tenant alerts through the per-broker rule, but counts them toward the total', () => {
    const t1 = row({ kind: 'TENANT_ALERT', brokerId: null, to: '+250700000099' });
    const t2 = row({ kind: 'TENANT_ALERT', brokerId: null, to: '+250700000099' });
    const b = row({ brokerId: 'B' });
    const plan = base([t1, t2, b], { cap: 2 });
    expect(plan.send).toEqual([t1, t2]);
    expect(plan.hold).toEqual([{ row: b, reason: 'daily-cap' }]);
  });

  it('skips opted-out brokers at any hour, by id or by number, never a tenant alert', () => {
    const byId = row({ brokerId: 'gone' });
    const byPhone = row({ brokerId: null, kind: 'BROKER_REQUEST', to: '+250700000055' });
    const alert = row({ kind: 'TENANT_ALERT', brokerId: null, to: '+250700000055' });
    const plan = base([byId, byPhone, alert], {
      now: kigali('2026-10-21T23:00:00'),
      optedOutBrokers: new Set(['gone']),
      optedOutPhones: new Set(['250700000055']),
    });
    expect(plan.skip.map((s) => s.row)).toEqual([byId, byPhone]);
    expect(plan.hold).toEqual([{ row: alert, reason: 'quiet-hours' }]);
  });
});

describe('wa outbox — replies', () => {
  it.each(['STOP', 'stop', '  Stop  ', 'stop.', 'HAGARIKA', 'hagarika!', 'ARRÊTE', 'arrête', 'ARRETE', 'Unsubscribe'])('%s opts out', (t) => {
    expect(isOptOut(t)).toBe(true);
  });

  it.each(['stop by tomorrow?', 'I have a 2 bed', 'no stop', '', null])('%s does not', (t) => {
    expect(isOptOut(t)).toBe(false);
  });

  it('reads text from plain, extended and captioned messages', () => {
    expect(messageText({ conversation: ' STOP ' })).toBe('STOP');
    expect(messageText({ extendedTextMessage: { text: 'yes I have one' } })).toBe('yes I have one');
    expect(messageText({ imageMessage: { caption: '350k Kicukiro' } })).toBe('350k Kicukiro');
    expect(messageText(null)).toBe('');
  });

  it('finds the sender number, preferring the phone over a lid, ignoring groups', () => {
    expect(senderPhone({ remoteJid: '250700000011@s.whatsapp.net' })).toBe('250700000011');
    expect(senderPhone({ remoteJid: '123456789@lid', remoteJidAlt: '250700000012@s.whatsapp.net' })).toBe('250700000012');
    expect(senderPhone({ remoteJid: '123456789@lid' })).toBeNull();
    expect(senderPhone({ remoteJid: '120363000000000000@g.us' })).toBeNull();
  });
});

describe("broker bursts", () => {
  it("reads an album and its caption as one reply per broker", async () => {
    const { groupByPhone, isImage } = await import("../../scripts/wa/outbox-pure");
    const items = [
      { id: "1", phone: "250700000011", text: "", image: true, type: "imageMessage" },
      { id: "2", phone: "250700000011", text: "", image: true, type: "imageMessage" },
      { id: "3", phone: "250700000011", text: "Kibagabaga\n2 bedrooms\nPrice: 300k", image: false, type: "conversation" },
      { id: "4", phone: "250700000017", text: "How much?", image: false, type: "conversation" },
      { id: "5", phone: null, text: "group noise", image: false, type: "conversation" },
    ];
    const groups = groupByPhone(items);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ phone: "250700000011", imageIds: ["1", "2"], text: "Kibagabaga\n2 bedrooms\nPrice: 300k" });
    expect(isImage({ imageMessage: {} })).toBe(true);
    expect(isImage({ conversation: "hi" }, "conversation")).toBe(false);
  });
});

describe('wa outbox — a broker is never pestered', () => {
  const now = kigali('2026-11-01T10:00:00');
  const ago = (h: number) => new Date(now.getTime() - h * 3_600_000);

  it('caps asks at three a week', () => {
    expect(brokerRest([ago(2), ago(30), ago(60)], ago(1), now)).toBe('broker-week');
    expect(brokerRest([ago(2), ago(30), ago(24 * 8)], ago(1), now)).toBeNull();
  });

  it('rests a broker for two weeks after two asks in a row went unanswered (11-01: "you keep sending sending??")', () => {
    expect(brokerRest([ago(2), ago(30)], null, now)).toBe('broker-resting');
    expect(brokerRest([ago(2), ago(30)], ago(40), now)).toBe('broker-resting');
    // They answered the older ask: only the newest is still open.
    expect(brokerRest([ago(2), ago(30)], ago(20), now)).toBeNull();
    // The rest ends two weeks after the last ask.
    expect(brokerRest([ago(24 * 15), ago(24 * 16)], null, now)).toBeNull();
    expect(brokerRest([ago(2)], null, now)).toBeNull();
  });
});

describe('wa outbox — opting out in a sentence', () => {
  it.each(['stop', 'STOP!', 'Please stop', 'stop sending me these', "don't message me again", 'you keep sending sending??', 'Leave me alone', 'wrong number', 'Ntimwongere', 'Sinshaka', 'Arrêtez de m’écrire'])('"%s" opts out', (t) => {
    expect(isOptOut(t.replace('’', "'"))).toBe(true);
  });
  it.each(['stop by tomorrow at 3', 'Yes it is available', 'When can you stop by to see it?', 'Price 300k, no stopping fee'])('"%s" does not', (t) => {
    expect(isOptOut(t)).toBe(false);
  });
});

describe('wa outbox — STOP means nothing more reaches the tenant', () => {
  it('skips every tenant alert to a number that said STOP, in any spelling of the number', () => {
    const alert = row({ kind: 'TENANT_ALERT', brokerId: null, to: '+250720000015', label: 'tenant', createdAt: kigali('2026-10-21T09:50:00') });
    const plan = base([alert], { stoppedTenants: new Set(['250720000015']) });
    expect(plan.send).toHaveLength(0);
    expect(plan.skip).toEqual([{ row: alert, reason: 'tenant-stop' }]);
  });

  it('still sends to a tenant who did not say STOP', () => {
    const alert = row({ kind: 'TENANT_ALERT', brokerId: null, to: '+250720000016', label: 'tenant', createdAt: kigali('2026-10-21T09:50:00') });
    expect(base([alert], { stoppedTenants: new Set(['250720000015']) }).send).toEqual([alert]);
  });
});

describe('wa outbox — a tenant alert that would arrive too late is dropped', () => {
  it('drops a viewing reminder queued more than 3 h ago ("in 2 h" after the viewing)', () => {
    const reminder = row({ kind: 'TENANT_ALERT', brokerId: null, label: 'tenant-reminder-2h', createdAt: kigali('2026-10-21T06:30:00') });
    expect(base([reminder]).skip).toEqual([{ row: reminder, reason: 'stale-alert' }]);
  });

  it('keeps an answer queued overnight (quiet hours), drops one from yesterday', () => {
    const overnight = row({ kind: 'TENANT_ALERT', brokerId: null, label: 'tenant', createdAt: kigali('2026-10-20T21:00:00') });
    const old = row({ kind: 'TENANT_ALERT', brokerId: null, label: 'tenant', createdAt: kigali('2026-10-20T12:00:00') });
    const plan = base([overnight, old]);
    expect(plan.send).toEqual([overnight]);
    expect(plan.skip).toEqual([{ row: old, reason: 'stale-alert' }]);
  });
});

describe('wa outbox — what the agent cannot read as words', () => {
  it('knows a voice note, a photo and a location', async () => {
    const { isMedia } = await import('../../scripts/wa/outbox-pure');
    expect(isMedia({ audioMessage: {} })).toBe(true);
    expect(isMedia(null, 'imageMessage')).toBe(true);
    expect(isMedia({ locationMessage: { degreesLatitude: -1.9 } })).toBe(true);
    expect(isMedia({ conversation: 'hello' })).toBe(false);
  });
});

describe('wa outbox — a broker quoting our ask', () => {
  it('finds the quoted message id in any message kind', async () => {
    const { quotedId } = await import('../../scripts/wa/outbox-pure');
    expect(quotedId({ extendedTextMessage: { text: 'yes', contextInfo: { stanzaId: 'ABC123' } } })).toBe('ABC123');
    expect(quotedId({ imageMessage: { caption: '300k', contextInfo: { stanzaId: 'XYZ' } } })).toBe('XYZ');
    expect(quotedId({ conversation: 'yes' })).toBeNull();
    expect(quotedId(null)).toBeNull();
  });
});

describe('the clock no longer loses a deal sheet or a check-in (2026-11-07)', () => {
  const alert = (label: string, createdAt: string) => row({ kind: 'TENANT_ALERT', brokerId: null, to: '+250720000011', label, createdAt: kigali(createdAt) });

  it('a deal sheet after 20:00 still goes until 22:00; a plain alert waits for the morning', async () => {
    const { ALERT_LABEL } = await import('../../scripts/wa/outbox-pure');
    const sheet = alert(ALERT_LABEL.dealSheet, '2026-11-06T20:38:00');
    const plain = alert('tenant', '2026-11-06T20:38:00');
    const p = base([sheet, plain], { now: kigali('2026-11-06T20:40:00') });
    expect(p.send.map((r) => r.id)).toEqual([sheet.id]);
    expect(p.hold.map((h) => [h.row.id, h.reason])).toEqual([[plain.id, 'quiet-hours']]);
    const late = base([alert(ALERT_LABEL.dealSheet, '2026-11-06T21:59:00')], { now: kigali('2026-11-06T22:00:00') });
    expect(late.send).toHaveLength(0);
    expect(late.hold[0]?.reason).toBe('quiet-hours');
  });

  it('an alert is late 20 h after it could first go, not after it was queued', () => {
    const q = alert('tenant-broker-answer', '2026-11-06T21:00:00');
    // First sendable 08:00 on the 7th: still good at 18:00 that day...
    expect(base([q], { now: kigali('2026-11-07T18:00:00') }).send.map((r) => r.id)).toEqual([q.id]);
    // ...and too late by 05:00 on the 8th (21 h after 08:00).
    expect(base([q], { now: kigali('2026-11-08T05:00:00') }).skip.map((s) => s.reason)).toEqual(['stale-alert']);
  });

  it('a 2 h reminder still counts 3 h from being queued: never after the viewing', async () => {
    const { reminderLabel } = await import('../../scripts/wa/outbox-pure');
    const r = alert(reminderLabel('2h', 7), '2026-11-07T05:00:00');
    expect(base([r], { now: kigali('2026-11-07T08:30:00') }).skip.map((s) => s.reason)).toEqual(['stale-alert']);
  });

  it('"how did the viewing go?" is due 3 h after the visit, or at 08:00 when that is in quiet hours', async () => {
    const { afterViewingAt } = await import('../../scripts/wa/outbox-pure');
    expect(afterViewingAt(kigali('2026-11-07T16:30:00')).getTime()).toBe(kigali('2026-11-07T19:30:00').getTime());
    expect(afterViewingAt(kigali('2026-11-07T17:30:00')).getTime()).toBe(kigali('2026-11-08T08:00:00').getTime());
    expect(afterViewingAt(kigali('2026-11-08T03:00:00')).getTime()).toBe(kigali('2026-11-08T08:00:00').getTime());
  });

  it('reads a reminder label back to its visit, and leaves other labels alone', async () => {
    const { reminderLabel, reminderOf, isTimedReminder } = await import('../../scripts/wa/outbox-pure');
    expect(reminderOf(reminderLabel('after', 42))).toEqual({ mark: 'after', visitId: 42 });
    expect(reminderOf('tenant-reminder-2h')).toBeNull();
    expect(reminderOf('tenant')).toBeNull();
    expect(isTimedReminder(reminderLabel('24h', 1))).toBe(true);
    expect(isTimedReminder('tenant-reminder-2h')).toBe(true);
    expect(isTimedReminder(reminderLabel('after', 1))).toBe(false);
  });
});

describe('passes on events instead of every 2 minutes (2026-11-07)', () => {
  it('a kick runs one pass after its delay; kicks before it merge, an earlier one moves it up', async () => {
    const { vi } = await import('vitest');
    const { passScheduler } = await import('../../scripts/wa/outbox-pure');
    vi.useFakeTimers();
    try {
      const run = vi.fn(async () => ({}));
      const s = passScheduler(run);
      s.kick('broker-message', 8_000);
      s.kick('queued', 3_000);
      s.kick('later', 20_000);
      await vi.advanceTimersByTimeAsync(2_999);
      expect(run).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(run).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledWith('queued');
      await vi.advanceTimersByTimeAsync(60_000);
      expect(run).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a kick during a pass runs after it, not on top of it', async () => {
    const { vi } = await import('vitest');
    const { passScheduler } = await import('../../scripts/wa/outbox-pure');
    vi.useFakeTimers();
    try {
      const run = vi.fn(async () => ({}));
      const s = passScheduler(run);
      s.enter();
      s.kick('queued', 0);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(run).not.toHaveBeenCalled();
      s.leave();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(run).toHaveBeenCalledWith('again');
    } finally {
      vi.useRealTimers();
    }
  });

  it('another process holding the lease: tried again, a bounded number of times', async () => {
    const { vi } = await import('vitest');
    const { passScheduler } = await import('../../scripts/wa/outbox-pure');
    vi.useFakeTimers();
    try {
      const run = vi.fn(async () => ({ locked: true }));
      const s = passScheduler(run, { retryMs: 15_000, maxTries: 2 });
      s.kick('queued', 0);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(15_000);
      await vi.advanceTimersByTimeAsync(15_000);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(run).toHaveBeenCalledTimes(3);
      expect(s.nextAt()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('brokers stay at a person\'s pace: no message within 2 min of the last one', async () => {
    const { brokerGapLeft } = await import('../../scripts/wa/outbox-pure');
    const now = kigali('2026-11-07T10:00:00');
    expect(brokerGapLeft([], now)).toBe(0);
    expect(brokerGapLeft([{ kind: 'BROKER_REQUEST', sentAt: kigali('2026-11-07T09:59:30') }], now)).toBe(90_000);
    expect(brokerGapLeft([{ kind: 'BROKER_REQUEST', sentAt: kigali('2026-11-07T09:57:00') }], now)).toBe(0);
    // A tenant alert does not count against brokers.
    expect(brokerGapLeft([{ kind: 'TENANT_ALERT', sentAt: kigali('2026-11-07T09:59:59') }], now)).toBe(0);
  });
});

describe('wa outbox — the line\'s own replies', () => {
  it('sends an auto-* reply to a broker asked today or resting, where a new ask waits', () => {
    const to = '+250700000099';
    const lastSentAt = new Map([[recipientKey({ brokerId: 'bx', to }), kigali('2026-10-21T09:00:00')]]);
    const resting = new Map([['250700000099', 'broker-week' as const]]);
    const ask = row({ kind: 'BROKER_REQUEST', to, brokerId: 'bx', label: 'ask' });
    const reply = row({ kind: 'BROKER_REQUEST', to, brokerId: 'bx', label: 'auto-intro' });
    const plan = base([ask, reply], { lastSentAt, resting });
    expect(plan.send.map((r) => r.label)).toEqual(['auto-intro']);
    expect(plan.hold.map((h) => h.reason)).toEqual(['broker-today']);
  });
});


describe('messages to Mkan\'s person (2026-11-15)', () => {
  const rep = '250788000111';
  const row = (id: string, to: string, label: string, kind: OutboxRow['kind'] = 'TENANT_ALERT'): OutboxRow => ({ id, kind, to, brokerId: null, createdAt: kigali('2026-10-21T09:59:00'), label } as OutboxRow);

  it('are exempt from the daily cap, and do not spend it', () => {
    const plan = base([row('a', `+${rep}`, 'loop:t1:5811:PICKED'), row('b', '+250788999999', 'tenant-match')], { sentToday: 40, capExempt: new Set([rep]) });
    expect(plan.send.map((r) => r.id)).toEqual(['a']);
    expect(plan.hold.map((h) => [h.row.id, h.reason])).toEqual([['b', 'daily-cap']]);
  });

  it('read MKAN_REP_WHATSAPP when no list is given', () => {
    const was = process.env.MKAN_REP_WHATSAPP;
    process.env.MKAN_REP_WHATSAPP = `+${rep}`;
    try {
      const plan = base([row('a', `+${rep}`, 'rep-after:v1')], { sentToday: 40 });
      expect(plan.send.map((r) => r.id)).toEqual(['a']);
    } finally {
      if (was === undefined) delete process.env.MKAN_REP_WHATSAPP;
      else process.env.MKAN_REP_WHATSAPP = was;
    }
  });

  it('may go from 06:00 to 22:00, so the 20:00 schedule does not wait for the morning', () => {
    const at2000 = { now: kigali('2026-10-21T20:00:00') };
    const mine = row('s', `+${rep}`, 'loop:schedule:2026-10-21:pm');
    expect(base([mine], { ...at2000, capExempt: new Set([rep]) }).send).toHaveLength(1);
    expect(base([mine], { now: kigali('2026-10-21T07:00:00'), capExempt: new Set([rep]) }).send).toHaveLength(1);
    // A tenant's alert is still held after 20:00.
    expect(base([row('t', '+250788999999', 'tenant-match')], at2000).hold.map((h) => h.reason)).toEqual(['quiet-hours']);
  });
});

describe('wa outbox — a paying subscriber', () => {
  const resting = new Map([['250700000077', 'broker-week' as const]]);

  it('is not held by the weekly budget that holds an ordinary ask', () => {
    const lead = row({ kind: 'BROKER_REQUEST', to: '+250700000077', label: 'sub-lead' });
    expect(base([lead], { resting }).send).toEqual([lead]);
    const ask = row({ kind: 'BROKER_REQUEST', to: '+250700000077', label: 'Some Agency' });
    expect(base([ask], { resting }).hold).toEqual([{ row: ask, reason: 'broker-week' }]);
  });

  it('still gets one message a day', () => {
    const rows = [row({ kind: 'BROKER_REQUEST', to: '+250700000078', brokerId: null, label: 'sub-renewal' }), row({ kind: 'BROKER_REQUEST', to: '+250700000078', brokerId: null, label: 'sub-lead' })];
    expect(base(rows).send).toHaveLength(1);
  });

  it('knows its labels', () => {
    expect(isSubscriberLine('sub-lead')).toBe(true);
    expect(isSubscriberLine('auto-sub-receipt')).toBe(false);
    expect(isSubscriberLine(null)).toBe(false);
  });
});

describe('a booked viewing is told even when the day cap is full', () => {
  const tenant = (label: string, createdAt = '2026-10-21T09:30:00') => row({ kind: 'TENANT_ALERT', brokerId: null, label, createdAt: kigali(createdAt) });

  it('sends the confirmation, reminders and the broker\'s "booked" past a full cap', () => {
    const owed = [
      tenant(ALERT_LABEL.viewingConfirmed),
      tenant(reminderLabel('2h', 7)),
      tenant(reminderLabel('after', 7)),
      row({ kind: 'BROKER_REQUEST', label: 'auto-viewing-booked:7173', createdAt: kigali('2026-10-21T09:30:00') }),
    ];
    const plan = base(owed, { sentToday: 43 });
    expect(plan.send).toEqual(owed);
    expect(plan.hold).toEqual([]);
  });

  it('still holds everything else, including a deal sheet and a status line', () => {
    const other = [tenant(ALERT_LABEL.dealSheet), tenant(ALERT_LABEL.brokerAnswer), row({ kind: 'BROKER_REQUEST', label: 'auto-viewing-ask:7173' })];
    expect(base(other, { sentToday: 40 }).hold.map((h) => h.reason)).toEqual(['daily-cap', 'daily-cap', 'daily-cap']);
  });

  it('does not push out a confirmation that is already hours late', () => {
    const late = tenant(ALERT_LABEL.viewingConfirmed, '2026-10-21T08:00:00');
    expect(base([late], { sentToday: 40, now: kigali('2026-10-21T11:30:00') }).send).toEqual([]);
  });
});

describe("a booked viewing's broker reminder and place question", () => {
  const broker = (label: string, createdAt = '2026-10-21T09:30:00', over: Partial<OutboxRow> = {}) => row({ kind: 'BROKER_REQUEST', label, createdAt: kigali(createdAt), ...over });
  const remind = () => brokerReminderLabel('2h', 7, kigali('2026-10-21T12:00:00'));

  it('goes past a full cap and two unanswered messages, ahead of older asks', () => {
    const owed = [broker(remind()), broker('auto-ask-place:remind:v7')];
    const unansweredToday = new Map(owed.map((r) => [r.to.replace('+', ''), 2]));
    expect(base(owed, { sentToday: 43, unansweredToday }).send).toEqual(owed);
    const older = broker('auto-connected:7571', '2026-10-21T08:00:00');
    expect(base([older, owed[0]!]).send).toEqual([owed[0], older]);
  });

  it('is dropped three hours on, never "in 2 h" after the viewing', () => {
    const late = broker(remind(), '2026-10-21T08:00:00');
    expect(base([late], { now: kigali('2026-10-21T11:30:00') }).skip).toEqual([{ row: late, reason: 'stale' }]);
  });

  it('is skipped like every broker row while broker sends are off', () => {
    expect(base([broker(remind())], { brokerSendsOff: true }).skip.map((s) => s.reason)).toEqual(['sends-off']);
  });
});
