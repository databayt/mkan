/**
 * Missed normal-phone (GSM) calls on the Mkan line → one WhatsApp message (2026-12-09, issue #129) — pure, no I/O.
 *
 * People ring +250 780 984 777 by ordinary phone; the owner never answers. macOS mirrors the iPhone's call
 * history ("Calls on Other Devices") into CallHistory.storedata; missed-calls.ts reads that table and this file
 * decides which rows are a missed incoming GSM call worth one chat message. The send rules are call-nudge-pure's
 * (nudgeVerdict, NUDGE_GAP_MS, RECENT_CHAT_MS) — the same ones a missed WhatsApp call gets.
 */
import { normaliseRwPhone } from '../crm/brokers-pure';
import { NUDGE_GAP_MS, RECENT_CHAT_MS, nudgeVerdict, type NudgeFacts, type NudgeVerdict } from '../../src/components/agent/call-nudge-pure';

export { NUDGE_GAP_MS, RECENT_CHAT_MS };

/** Apple's epoch (2001-01-01) in unix seconds. */
export const APPLE_EPOCH = 978_307_200;
/** Only calls this recent are nudged: later than that the caller has moved on, and a late "hi" reads as spam. */
export const MISSED_WINDOW_MS = 2 * 3_600_000;
/** No row newer than this means the iPhone is not syncing calls to this Mac. */
export const STALE_SYNC_MS = 3 * 24 * 3_600_000;
export const GSM_PROVIDER = 'com.apple.Telephony';
export const SYNC_WARNING = "Call history isn't syncing to this Mac — turn on iPhone Settings → Phone → Calls on Other Devices";

/** A ZCALLRECORD row as read from the database. */
export interface CallRow {
  date: number | null; // ZDATE, Apple epoch seconds
  address: unknown; // ZADDRESS: text, or a blob holding text
  answered: number | null;
  originated: number | null;
  duration: number | null;
  provider: string | null;
}

export interface MissedCall {
  /** E.164 digits without the plus. */
  phone: string;
  /** When the call came in, unix ms. */
  at: number;
}

export const appleToMs = (zdate: number): number => (zdate + APPLE_EPOCH) * 1000;

const text = (v: unknown): string => (typeof v === 'string' ? v : ArrayBuffer.isView(v) ? Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('utf8') : '');

/** The address of a call as digits (no plus): a Rwandan mobile any way it is written, else a `+<country>…` number; null for junk or a hidden number. */
export function callerDigits(address: unknown): string | null {
  const raw = text(address).trim();
  if (!raw) return null;
  const rw = normaliseRwPhone(raw);
  if (rw) return rw.replace(/\D/g, '');
  const m = /^\+(\d{8,15})$/.exec(raw.replace(/[\s().-]/g, ''));
  return m ? m[1]! : null;
}

/** The newest ZDATE in the table, as ms; null for an empty table. */
export function newestCallMs(rows: readonly Pick<CallRow, 'date'>[]): number | null {
  let max = -Infinity;
  for (const r of rows) if (typeof r.date === 'number' && r.date > max) max = r.date;
  return Number.isFinite(max) ? appleToMs(max) : null;
}

/** True when the newest row is older than STALE_SYNC_MS (or there is none): the phone is not sharing its calls. */
export const syncIsStale = (newestMs: number | null, now: number): boolean => newestMs === null || now - newestMs > STALE_SYNC_MS;

/** Missed incoming GSM calls in the last 2 h, one per number (the latest), oldest first. */
export function missedCalls(rows: readonly CallRow[], now: number): MissedCall[] {
  const byPhone = new Map<string, MissedCall>();
  for (const r of rows) {
    if (typeof r.date !== 'number') continue;
    if (r.originated !== 0 || r.answered !== 0) continue; // 1 = we dialled it / someone picked up
    if (r.provider !== GSM_PROVIDER) continue; // FaceTime and WhatsApp calls are not a phone call to the SIM
    const at = appleToMs(r.date);
    if (at > now + 60_000 || now - at > MISSED_WINDOW_MS) continue;
    const phone = callerDigits(r.address);
    if (!phone) continue;
    const prev = byPhone.get(phone);
    if (!prev || at > prev.at) byPhone.set(phone, { phone, at });
  }
  return [...byPhone.values()].sort((a, b) => a.at - b.at);
}

/** The shared verdict, with the call's own time as "now" never used: the nudge rules look at the clock, not the ring. */
export function verdictFor(call: MissedCall, facts: Omit<NudgeFacts, 'phone' | 'answered'>): NudgeVerdict {
  return nudgeVerdict({ ...facts, phone: call.phone, answered: false });
}

/** WaState / OutboundMessage naming: one label per number per Kigali day. */
export const gsmLabel = (phone: string, day: string): string => `call-gsm:${phone}:${day}`;
