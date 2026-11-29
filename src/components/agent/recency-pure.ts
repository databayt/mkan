/**
 * Fresh ads first, and who is worth a pre-verify ask. Pure, so the rules are tested.
 *
 * Prod, 2026-11-29: since 11-15 the line made 27 availability asks and not one came back "available" (8 taken,
 * 15 silent). The median home was ~10 days old when its broker was asked, while 61 fresh ones had landed in the
 * last 3 days; 23 of 33 brokers had ever answered. A home that is days old is more often still free, and a
 * broker who answers is worth the one ask a day he gets. So:
 *
 *   - ranking adds `recencyPoints` by the ad's own date (the TikTok post date, else when Mkan first saw it);
 *   - pre-verify (driver.ts verifyTop) asks the fresh homes of brokers who answer, and never a broker who was
 *     asked SILENT_ASKS times and never answered.
 */

const DAY_MS = 86_400_000;

/** An ad this young (days) is "fresh": a strong boost. */
export const FRESH_DAYS = 3;
/** Up to this old is still recent: a mild boost. */
export const RECENT_DAYS = 7;
/** Older than this is stale: demoted hard, shown only when nothing fresher fits. */
export const STALE_DAYS = 14;

export const FRESH_POINTS = 14;
export const RECENT_POINTS = 6;
export const STALE_POINTS = -25;

/** Sent asks without a single answer before a broker is never a pre-verify target. */
export const SILENT_ASKS = 3;

/** Days since the ad was posted; null when the date is unknown or in the future by more than a day's clock skew. */
export function adAgeDays(adAt: Date | string | null | undefined, now: Date): number | null {
  if (!adAt) return null;
  const t = adAt instanceof Date ? adAt.getTime() : Date.parse(adAt);
  if (Number.isNaN(t)) return null;
  return Math.max(0, (now.getTime() - t) / DAY_MS);
}

/**
 * The ranking points for an ad's age: ≤ 3 days strong, 4–7 mild, 8–14 none, > 14 strongly negative. An ad whose
 * date is unknown neither gains nor loses (a host's own home, an old import).
 */
export function recencyPoints(adAt: Date | string | null | undefined, now: Date): number {
  const age = adAgeDays(adAt, now);
  if (age == null) return 0;
  if (age <= FRESH_DAYS) return FRESH_POINTS;
  if (age <= RECENT_DAYS) return RECENT_POINTS;
  if (age <= STALE_DAYS) return 0;
  return STALE_POINTS;
}

/** What pre-verify knows about the brokers of one home (broker.ts brokerQualityFor). */
export interface HomeBrokerQuality {
  /** Someone with a number can be asked about this home at all. */
  hasBroker: boolean;
  /** Every broker who posted it was asked SILENT_ASKS+ times and never answered. */
  allSilent: boolean;
  /** The best 30-day answer rate among the brokers who are not silent, smoothed (0..1). */
  rate: number;
}

/** A broker's counts: asked SILENT_ASKS+ times (sent), answered none. */
export const neverAnswers = (s: { askedLong: number; answeredLong: number }): boolean => s.askedLong >= SILENT_ASKS && s.answeredLong === 0;

/** The quality of a home's brokers from their signals: silent ones do not count; the best of the rest sets the rate. */
export function homeBrokerQuality(signals: readonly { asked: number; answered: number; askedLong: number; answeredLong: number }[]): HomeBrokerQuality {
  const usable = signals.filter((s) => !neverAnswers(s));
  const rate = usable.reduce((best, s) => Math.max(best, (s.answered + 1) / (s.asked + 2)), 0);
  return { hasBroker: signals.length > 0, allSilent: signals.length > 0 && usable.length === 0, rate };
}

/** What target selection reads about one candidate home. */
export interface PreverifyCandidate {
  id: number;
  adAt?: Date | string | null;
  availability?: string;
}

/**
 * Which of the shortlisted homes to ask about before the tenant sees any. A broker-confirmed home keeps its place
 * (it costs no ask); the rest are ordered fresh first, then by the broker's answer rate, and a home whose brokers
 * all went silent is never a target. Ties keep the ranking's order. At most `n`.
 */
export function preverifyTargets<T extends PreverifyCandidate>(items: readonly T[], quality: ReadonlyMap<number, HomeBrokerQuality>, now: Date, n: number): T[] {
  const confirmed = (x: T) => x.availability === "confirmed";
  const askable = items.filter((x) => confirmed(x) || !quality.get(x.id)?.allSilent);
  const weight = (x: T) => recencyPoints(x.adAt, now) + (quality.get(x.id)?.rate ?? 0.5) * 20;
  return askable
    .map((x, i) => ({ x, i, c: confirmed(x), w: weight(x) }))
    .sort((a, b) => Number(b.c) - Number(a.c) || b.w - a.w || a.i - b.i)
    .slice(0, n)
    .map((e) => e.x);
}
