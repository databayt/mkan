/**
 * Broker reliability — pure, tested; docs/engage.md has the maths and the reasons.
 *
 * Four honest measures, each with a MINIMUM SAMPLE below which it is "not enough data" (null), never a guess:
 *
 *   answer   = (answered + 1) / (asked + 2)               share of availability asks they answered (Laplace; needs asked >= 3)
 *   honest   = (kept + 1) / (yes + 2)                     of their "yes it is free", how many held: kept = yes - yesThenTaken
 *                                                         (a yes later "taken" before any viewing is the bait-and-switch the
 *                                                         tenant pays for; needs yes >= 2)
 *   speed    = clamp(1 - ln(m / 60) / ln(1440 / 60), 0, 1) from the median reply minutes m: 1 at 1 h or faster, 0 at a day or slower
 *   rating   = ((n * avg + 3 * 3.5) / (n + 3) - 1) / 4    tenant 1-5 ratings shrunk toward 3.5 with weight 3 (needs n >= 3)
 *
 *   score (0-100) = 100 * sum(w_i * x_i) / sum(w_i) over the measures that have enough data,
 *                   with w = answer .35, honest .30, speed .15, rating .20
 *
 * Tier (needs evidence, not just a score):
 *   gold    score >= 80 and asked >= 10 and yes >= 3
 *   silver  score >= 60 and asked >= 5
 *   bronze  score is known (asked >= 3)
 *   none    fewer than 3 asks: not rated yet (a new broker is neither punished nor promoted)
 *
 * The ranker adds a small boost for the tier (TIER_RANK_POINTS), far below a confirmed-free home (+20) or a
 * budget fit (+30): trust breaks ties, it does not outrank a home that fits.
 */

export type Tier = "gold" | "silver" | "bronze";

export interface BrokerStats {
  /** Availability asks sent / answered (any answer). */
  asked: number;
  answered: number;
  /** "Yes, it is free" answers, and how many of those were later "taken" before a viewing happened. */
  yes: number;
  yesThenTaken: number;
  /** Median minutes to reply (Broker.replyMinutes), null when unknown. */
  replyMinutes: number | null;
  /** Tenant ratings 1-5 after viewings (AgentEvent feedback kind "score", who "tenant"). */
  ratingN: number;
  ratingAvg: number | null;
}

export interface BrokerScore {
  /** 0-100, null when there is not enough data for any measure. */
  score: number | null;
  tier: Tier | null;
  parts: { answer: number | null; honest: number | null; speed: number | null; rating: number | null };
}

export const WEIGHTS = { answer: 0.35, honest: 0.3, speed: 0.15, rating: 0.2 } as const;
export const MIN_ASKED = 3;
export const MIN_YES = 2;
export const MIN_RATINGS = 3;
export const TIERS = {
  gold: { score: 80, asked: 10, yes: 3 },
  silver: { score: 60, asked: 5 },
} as const;
/** Added to a home's rank score for its broker's tier; modest on purpose (a confirmed-free home is +20). */
export const TIER_RANK_POINTS: Record<Tier, number> = { gold: 6, silver: 3, bronze: 0 };

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export const answerRate = (answered: number, asked: number): number | null => (asked >= MIN_ASKED ? (answered + 1) / (asked + 2) : null);
export const honestRate = (yes: number, yesThenTaken: number): number | null => (yes >= MIN_YES ? (Math.max(0, yes - yesThenTaken) + 1) / (yes + 2) : null);
export const speedOf = (minutes: number | null): number | null => (minutes != null && minutes > 0 ? clamp01(1 - Math.log(minutes / 60) / Math.log(1440 / 60)) : null);
export const ratingOf = (n: number, avg: number | null): number | null => (n >= MIN_RATINGS && avg != null ? ((n * avg + 3 * 3.5) / (n + 3) - 1) / 4 : null);

export function scoreBroker(s: BrokerStats): BrokerScore {
  const parts = {
    answer: answerRate(s.answered, s.asked),
    honest: honestRate(s.yes, s.yesThenTaken),
    speed: speedOf(s.replyMinutes),
    rating: ratingOf(s.ratingN, s.ratingAvg),
  };
  let num = 0;
  let den = 0;
  for (const k of Object.keys(parts) as (keyof typeof parts)[]) {
    const v = parts[k];
    if (v == null) continue;
    num += WEIGHTS[k] * v;
    den += WEIGHTS[k];
  }
  // No answer measure means fewer than MIN_ASKED asks: not rated, whatever else is known.
  if (parts.answer == null || den === 0) return { score: null, tier: null, parts };
  const score = Math.round((100 * num) / den);
  const tier: Tier = score >= TIERS.gold.score && s.asked >= TIERS.gold.asked && s.yes >= TIERS.gold.yes ? "gold" : score >= TIERS.silver.score && s.asked >= TIERS.silver.asked ? "silver" : "bronze";
  return { score, tier, parts };
}

export const tierRankPoints = (tier: Tier | null | undefined): number => (tier ? TIER_RANK_POINTS[tier] : 0);

/** What would lift this broker, in order of reach: the lever the weekly message names. */
export type Lever = "reply_faster" | "answer_more" | "mark_taken" | "none";

export function nextLever(s: BrokerStats, sc: BrokerScore): Lever {
  if (sc.tier === "gold") return "none";
  const gaps: [Lever, number][] = [];
  if (sc.parts.speed != null) gaps.push(["reply_faster", WEIGHTS.speed * (1 - sc.parts.speed)]);
  if (sc.parts.answer != null) gaps.push(["answer_more", WEIGHTS.answer * (1 - sc.parts.answer)]);
  if (sc.parts.honest != null && s.yesThenTaken > 0) gaps.push(["mark_taken", WEIGHTS.honest * (1 - sc.parts.honest)]);
  gaps.sort((a, b) => b[1] - a[1]);
  return gaps[0] && gaps[0][1] > 0.02 ? gaps[0][0] : "none";
}
