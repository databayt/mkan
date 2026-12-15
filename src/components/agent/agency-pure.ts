/**
 * Agency mode (2026-12-15): a chat opened from a licensed agency's page or home link answers from that
 * broker's own homes only. The first tenant message carries `agency: <Broker.id>` (like `pin`), so every
 * later turn of the chat reads its scope from the chat itself. The switch is per broker, off for all
 * (agency.ts); an ordinary chat has no `agency` and behaves as before.
 */

/** The WaState key holding `{ ids: string[] }`, the brokers whose chats are scoped. Empty = off for everyone. */
export const AGENCY_KEY = "agency:on";

/** `agency:<broker id>` in a first message (the agency page's WhatsApp button). cuid ids only. */
const TOKEN = /(?:^|\s)agency:([a-z0-9]{20,32})(?=\s|$)/i;

export function readAgencyToken(text: string): { id: string; rest: string } | null {
  const m = TOKEN.exec(text);
  return m ? { id: m[1]!, rest: text.replace(TOKEN, " ").replace(/\s+/g, " ").trim() } : null;
}

/** The agency a chat was opened for: the first tenant message that names one. */
export function agencyOfMessages(messages: unknown): string | null {
  if (!Array.isArray(messages)) return null;
  for (const m of messages) {
    const x = m as { role?: string; agency?: unknown };
    if (x?.role === "user") return typeof x.agency === "string" && x.agency ? x.agency : null;
  }
  return null;
}

/** The ids ranking may use in an agency chat; null (no scope) for an ordinary one. */
export function scopedIds<T extends { id: number }>(rows: T[], scope: ReadonlySet<number> | null | undefined): T[] {
  return scope ? rows.filter((r) => scope.has(r.id)) : rows;
}

export const isLicensed = (state: { ids?: unknown } | null | undefined, brokerId: string): boolean =>
  Array.isArray(state?.ids) && (state!.ids as unknown[]).includes(brokerId);
