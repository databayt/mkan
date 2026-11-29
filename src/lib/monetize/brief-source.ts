/**
 * Demand-led broker briefs: a brief goes to a broker for a tenant's need (not for one home) and counts as
 * answered when a home is offered back. The writer is src/components/agent/brief.ts; the counting rule is
 * its own `briefCounts` (brief-pure.ts), read here over AgentEvent rows so the two can never drift.
 * Pure — the loader hands rows in through a BriefSource, so the counting is tested without a database.
 */
import { BRIEF_OFFER_KIND, BRIEF_SENT_KIND, briefCounts } from "@/components/agent/brief-pure";

export interface BriefCounts {
  briefsSent: number;
  briefsWithOffer: number;
}

export type BriefEvent = { kind: string; payload?: unknown };

/** The brief events (sent + offered kinds) created since `since`. */
export interface BriefSource {
  events(since: Date): Promise<BriefEvent[]>;
}

export const BRIEF_KINDS = [BRIEF_SENT_KIND, BRIEF_OFFER_KIND] as const;

/** Offers are counted among the sent briefs, never above them (an offer whose brief fell out of the window). */
export function countBriefEvents(events: readonly BriefEvent[]): BriefCounts {
  const c = briefCounts(events);
  return { briefsSent: c.briefsSent, briefsWithOffer: Math.min(c.briefsWithOffer, c.briefsSent) };
}

/** Null when the source cannot be read: the part then says "not enough data", it never reads 0%. */
export async function readBriefCounts(source: BriefSource, since: Date): Promise<BriefCounts | null> {
  try {
    return countBriefEvents(await source.events(since));
  } catch {
    return null;
  }
}
