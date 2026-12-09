import { describe, expect, it } from 'vitest';
import { APPLE_EPOCH, GSM_PROVIDER, MISSED_WINDOW_MS, STALE_SYNC_MS, callerDigits, gsmLabel, missedCalls, newestCallMs, syncIsStale, verdictFor, type CallRow } from '../../scripts/calls/missed-calls-pure';
import { NUDGE_GAP_MS, RECENT_CHAT_MS } from '../../src/components/agent/call-nudge-pure';

const NOW = Date.parse('2026-12-09T10:00:00Z');
const z = (ms: number) => ms / 1000 - APPLE_EPOCH;
const row = (o: Partial<CallRow> = {}): CallRow => ({ date: z(NOW - 10 * 60_000), address: '+250788123456', answered: 0, originated: 0, duration: 0, provider: GSM_PROVIDER, ...o });

describe('callerDigits', () => {
  it('reads a Rwandan mobile any way it is written', () => {
    expect(callerDigits('0788 123 456')).toBe('250788123456');
    expect(callerDigits('+250788123456')).toBe('250788123456');
  });
  it('keeps another country as digits, reads a blob, drops junk', () => {
    expect(callerDigits('+249 91 234 5678')).toBe('249912345678');
    expect(callerDigits(Buffer.from('+250788123456'))).toBe('250788123456');
    expect(callerDigits('')).toBeNull();
    expect(callerDigits('12345')).toBeNull();
    expect(callerDigits(null)).toBeNull();
  });
});

describe('missedCalls', () => {
  it('keeps a missed incoming GSM call from the last 2 h', () => {
    expect(missedCalls([row()], NOW)).toEqual([{ phone: '250788123456', at: NOW - 10 * 60_000 }]);
  });
  it('drops answered, outgoing, non-GSM and old calls', () => {
    expect(missedCalls([row({ answered: 1 }), row({ originated: 1 }), row({ provider: 'com.apple.FaceTime' }), row({ date: z(NOW - MISSED_WINDOW_MS - 60_000) })], NOW)).toEqual([]);
  });
  it('one entry per number, the latest', () => {
    const r = missedCalls([row({ date: z(NOW - 50 * 60_000) }), row({ date: z(NOW - 5 * 60_000) })], NOW);
    expect(r).toHaveLength(1);
    expect(r[0]!.at).toBe(NOW - 5 * 60_000);
  });
});

describe('sync staleness', () => {
  it('is stale with no rows or an old newest row', () => {
    expect(syncIsStale(newestCallMs([]), NOW)).toBe(true);
    expect(syncIsStale(newestCallMs([row({ date: z(NOW - STALE_SYNC_MS - 1000) })]), NOW)).toBe(true);
    expect(syncIsStale(newestCallMs([row()]), NOW)).toBe(false);
  });
});

describe('verdict reuses the call-nudge rules', () => {
  const base = { own: new Set(['250780984777']), blocked: false, kind: null, lastNudgeAt: null, lastSentAt: null, now: NOW };
  const call = { phone: '250788123456', at: NOW };
  it('sends to a stranger', () => expect(verdictFor(call, base)).toEqual({ send: true }));
  it('not within a day of a nudge, not mid-chat, not a blocked number', () => {
    expect(verdictFor(call, { ...base, lastNudgeAt: NOW - NUDGE_GAP_MS + 60_000 })).toEqual({ send: false, why: 'deduped' });
    expect(verdictFor(call, { ...base, lastSentAt: NOW - RECENT_CHAT_MS + 60_000 })).toEqual({ send: false, why: 'mid-chat' });
    expect(verdictFor(call, { ...base, blocked: true })).toEqual({ send: false, why: 'blocked' });
  });
});

it('the label is per number per day', () => expect(gsmLabel('250788123456', '2026-12-09')).toBe('call-gsm:250788123456:2026-12-09'));
