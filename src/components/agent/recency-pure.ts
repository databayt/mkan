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

/** A home a broker confirmed free this recently ranks before every other home (2026-11-30). */
export const CONFIRMED_RECENT_HOURS = 72;
export const CONFIRMED_RECENT_POINTS = 40;

/** Whether a broker's yes is still fresh: confirmed within CONFIRMED_RECENT_HOURS. */
export function confirmedRecently(confirmedAt: Date | string | null | undefined, now: Date): boolean {
  if (!confirmedAt) return false;
  const t = confirmedAt instanceof Date ? confirmedAt.getTime() : Date.parse(confirmedAt);
  return !Number.isNaN(t) && now.getTime() - t >= -3_600_000 && now.getTime() - t < CONFIRMED_RECENT_HOURS * 3_600_000;
}

/** The ranking points on top of "confirmed": a yes from the last 72 hours outranks everything else; an older yes keeps its plain bonus. */
export const confirmedRecentPoints = (confirmedAt: Date | string | null | undefined, now: Date): number => (confirmedRecently(confirmedAt, now) ? CONFIRMED_RECENT_POINTS : 0);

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

/** An ad older than this (days) with no broker yes in the last UNCONFIRMED_DAYS is a ghost: a further modest demotion. */
export const GHOST_DAYS = 21;
export const UNCONFIRMED_DAYS = 7;
export const GHOST_POINTS = -10;

/**
 * The extra demotion for a ghost ad: older than GHOST_DAYS and no broker said "available" within UNCONFIRMED_DAYS
 * (Listing's AVAILABLE BrokerRequest answer, Candidate.confirmedAt). Adds to recencyPoints' STALE_POINTS; small next to
 * budget and area fit. An ad with an unknown date is never a ghost.
 */
export function ghostPoints(adAt: Date | string | null | undefined, confirmedAt: Date | string | null | undefined, now: Date): number {
  const age = adAgeDays(adAt, now);
  if (age == null || age <= GHOST_DAYS) return 0;
  const c = adAgeDays(confirmedAt, now);
  return c != null && c <= UNCONFIRMED_DAYS ? 0 : GHOST_POINTS;
}

/** What pre-verify knows about the brokers of one home (broker.ts brokerQualityFor). */
export interface HomeBrokerQuality {
  /** Someone with a number can be asked about this home at all. */
  hasBroker: boolean;
  /** No broker who posted it can be asked now: never answered in SILENT_ASKS+ asks, cooling, or rested. */
  allSilent: boolean;
  /** The best 30-day answer rate among the brokers who are not silent, smoothed (0..1). */
  rate: number;
  /** The first-ranked broker of the home (broker-rank.ts): two homes of one broker share his one ask a day. */
  brokerId?: string;
  /** That first-ranked broker has answered an ask before and can be asked now: their homes are checked first. */
  answers?: boolean;
}

/** A broker's counts: asked SILENT_ASKS+ times (sent), answered none. */
export const neverAnswers = (s: { askedLong: number; answeredLong: number }): boolean => s.askedLong >= SILENT_ASKS && s.answeredLong === 0;

/** The quality of a home's brokers from their signals: silent ones do not count; the best of the rest sets the rate. */
export function homeBrokerQuality(signals: readonly { asked: number; answered: number; askedLong: number; answeredLong: number; lastTwoSilent?: boolean; cooling?: boolean; resting?: boolean; held?: boolean }[], brokerId?: string): HomeBrokerQuality {
  // A cooling or rested broker gets no pre-verify ask either (broker-rank.ts).
  const usable = signals.filter((s) => !neverAnswers(s) && !s.cooling && !s.resting);
  // A broker whose last two asks went unanswered counts half: he is still asked when nobody else posted the home.
  const rate = usable.reduce((best, s) => Math.max(best, ((s.answered + 1) / (s.asked + 2)) * (s.lastTwoSilent ? 0.5 : 1)), 0);
  const first = signals[0];
  const answers = !!first && (first.answeredLong > 0 || first.answered > 0) && !first.lastTwoSilent && !first.cooling && !first.resting && !first.held;
  return { hasBroker: signals.length > 0, allSilent: signals.length > 0 && usable.length === 0, rate, ...(brokerId ? { brokerId } : {}), ...(answers ? { answers } : {}) };
}

/** What target selection reads about one candidate home. */
export interface PreverifyCandidate {
  id: number;
  adAt?: Date | string | null;
  availability?: string;
  /** When a broker said it is free (Listing.confirmedAt); a yes under 72 hours old leads. */
  confirmedAt?: Date | string | null;
}

/** An ad young enough to ask about first: RECENT_DAYS old at most, of unknown date, or a yes in the last 72 hours. */
function youngAd(x: PreverifyCandidate, now: Date): boolean {
  const age = adAgeDays(x.adAt, now);
  return age == null || age <= RECENT_DAYS || confirmedRecently(x.confirmedAt, now);
}

/**
 * Which of the shortlisted homes to ask about before the tenant sees any. A broker-confirmed home keeps its place
 * (it costs no ask); among the fresh ads (FRESH_DAYS), a home whose broker answers comes before one whose broker has not
 * (2026-12-12: 35 of 63 sent asks in 30 days got no answer), then fresh first and by answer rate. A home whose brokers
 * all went silent is never a target. An ad older than RECENT_DAYS is asked about only when no younger one is left to
 * ask (2026-12-05: 9% of the week's asks were about an ad under 3 days old). Ties keep the ranking's order. At most `n`.
 */
export function preverifyTargets<T extends PreverifyCandidate>(items: readonly T[], quality: ReadonlyMap<number, HomeBrokerQuality>, now: Date, n: number): T[] {
  const confirmed = (x: T) => x.availability === "confirmed";
  const askable = items.filter((x) => confirmed(x) || !quality.get(x.id)?.allSilent);
  const weight = (x: T) => recencyPoints(x.adAt, now) + (quality.get(x.id)?.rate ?? 0.5) * 20;
  const pool = askable.some((x) => !confirmed(x) && youngAd(x, now)) ? askable.filter((x) => confirmed(x) || youngAd(x, now)) : askable;
  const sorted = pool
    .map((x, i) => ({ x, i, c: confirmed(x), r: confirmedRecently(x.confirmedAt, now), a: !!quality.get(x.id)?.answers && (adAgeDays(x.adAt, now) ?? 0) <= FRESH_DAYS, f: (adAgeDays(x.adAt, now) ?? Infinity) <= FRESH_DAYS, w: weight(x) }))
    .sort((a, b) => Number(b.c) - Number(a.c) || Number(b.r) - Number(a.r) || Number(b.a) - Number(a.a) || Number(b.f) - Number(a.f) || b.w - a.w || a.i - b.i);
  // Up to n asks go out together, so they must reach different brokers: a broker gets one message a day (outbox-pure.ts),
  // and a second home of his would only wait in the outbox. A confirmed home costs no ask and always keeps its place.
  const taken = new Set<string>();
  const out: T[] = [];
  for (const e of sorted) {
    if (out.length >= n) break;
    const broker = quality.get(e.x.id)?.brokerId;
    if (!e.c && broker) {
      if (taken.has(broker)) continue;
      taken.add(broker);
    }
    out.push(e.x);
  }
  return out;
}

/**
 * Whether the tenant's own candidates leave nothing fresh to ask: no unconfirmed home, with a broker who can be asked,
 * posted within RECENT_DAYS. Pre-verify then also looks one step out (driver.ts widerFresh).
 */
export function noFreshToAsk(items: readonly PreverifyCandidate[], quality: ReadonlyMap<number, HomeBrokerQuality>, now: Date): boolean {
  return !items.some((x) => x.availability !== "confirmed" && !quality.get(x.id)?.allSilent && youngAd(x, now));
}

/**
 * The asks when the neighbourhood has only old ads (2026-12-30: 16 of a week's 22 asks about an ad over a week old
 * came from a search with no fresh home in the named neighbourhood). One stays on the best home where they asked (old
 * ads still come back free about as often: 13 of 67 in 30 days); the rest go to fresh homes of the same district. With
 * no fresh home there either, the tenant's own targets are unchanged. At most `n`, one per broker.
 */
export function widenedTargets<T extends PreverifyCandidate>(own: readonly T[], wider: readonly T[], quality: ReadonlyMap<number, HomeBrokerQuality>, now: Date, n: number): T[] {
  const first = preverifyTargets(own, quality, now, Math.min(n, 1));
  const taken = new Set(first.map((x) => quality.get(x.id)?.brokerId).filter(Boolean));
  const fresh = wider.filter((x) => {
    const q = quality.get(x.id);
    return youngAd(x, now) && !own.some((o) => o.id === x.id) && !q?.allSilent && !(q?.brokerId && taken.has(q.brokerId));
  });
  const more = preverifyTargets(fresh, quality, now, n - first.length);
  return more.length ? [...first, ...more] : preverifyTargets(own, quality, now, n);
}

const OUTSIDE_WORDS: Record<string, string> = { ar: "خارج", rw: "hanze ya", fr: "hors de", sw: "nje ya" };

/**
 * The name a tenant reads for a home checked outside the neighbourhood they asked for: every later line about it
 * ("still free", the intro, the deal sheet) takes the shortlist's title, and none of them says where the home is.
 */
export const outsideTitle = (title: string, lang: string, neighbourhood: string): string => `${title} (${OUTSIDE_WORDS[lang] ?? "outside"} ${neighbourhood})`;
