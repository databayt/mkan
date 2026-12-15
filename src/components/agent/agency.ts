import "server-only";

/**
 * Agency mode, the server half (agency-pure.ts): who is licensed, and which homes are theirs.
 * The switch is a WaState row, not a column: no migration, and the rows of a real broker stay untouched.
 * `pnpm wa:agency on|off <broker id>` flips it (scripts/agent/agency.ts).
 */
import { db } from "@/lib/db";
import { readState } from "./wa-state";
import { AGENCY_KEY, agencyOfMessages, isLicensed } from "./agency-pure";

export async function licensedIds(): Promise<string[]> {
  const s = await readState<{ ids?: string[] }>(AGENCY_KEY, {});
  return Array.isArray(s.ids) ? s.ids : [];
}

/** The licensed broker of a home (its link or its code), or null — the usual case. */
export async function agencyForHome(listingId: number): Promise<string | null> {
  const on = await licensedIds();
  if (on.length === 0) return null;
  const links = await db.listingBroker.findMany({ where: { listingId, brokerId: { in: on } }, select: { brokerId: true } });
  return links[0]?.brokerId ?? null;
}

/** An agency token's broker, only while it is switched on. */
export async function licensedBroker(brokerId: string): Promise<string | null> {
  return isLicensed({ ids: await licensedIds() }, brokerId) ? brokerId : null;
}

/** The home ids a licensed broker owns (a lost home stays out). Switched off → null: the chat is ordinary again. */
export async function agencyScope(messages: unknown): Promise<{ brokerId: string; name: string; ids: Set<number> } | null> {
  const brokerId = agencyOfMessages(messages);
  if (!brokerId || !(await licensedBroker(brokerId))) return null;
  const [links, broker] = await Promise.all([
    db.listingBroker.findMany({ where: { brokerId, listing: { lostAt: null } }, select: { listingId: true } }),
    db.broker.findUnique({ where: { id: brokerId }, select: { name: true } }),
  ]);
  return { brokerId, name: broker?.name ?? "", ids: new Set(links.map((l) => l.listingId)) };
}
