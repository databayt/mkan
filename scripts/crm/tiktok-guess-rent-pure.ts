/**
 * Lever 14 — "Guess the rent" (docs/tiktok-playbook.md, docs/engage.md): the rules and the words, pure.
 * Nothing here posts or replies: a person (or the standing task) picks a home from `guessEligible`, and the two
 * captions come from `guessCaption` (day 1, no price) and `revealCaption` (day 2, the broker's ask and the area range).
 * Rules: only a home a broker confirmed free in the last 72 h; the reveal quotes the broker's real ask; ranges only,
 * never "worth"; no automatic reply to a comment.
 */

export const GUESS_FRESH_HOURS = 72;
/** The series stays two posts a week so it never crowds the daily homes. */
export const GUESS_PER_WEEK = 2;
/** A range from fewer homes than this is a guess of ours, so the reveal leaves it out. */
export const GUESS_MIN_HOMES = 5;
export const guessRentOn = (env: Record<string, string | undefined> = process.env): boolean => env.TIKTOK_GUESS_RENT === '1';

export interface GuessHome {
  ref: string;
  area: string;
  bedrooms: number | null;
  priceMonth: number | null;
  /** When a broker last said this home is free (ms), null when none did. */
  confirmedFreeAt: number | null;
}

/** Homes fit for the series: price known and a broker's "free" no older than 72 h. */
export function guessEligible<T extends GuessHome>(homes: T[], now: number): T[] {
  const limit = GUESS_FRESH_HOURS * 3_600_000;
  return homes.filter((h) => !!h.priceMonth && h.priceMonth > 0 && h.confirmedFreeAt != null && h.confirmedFreeAt <= now && now - h.confirmedFreeAt <= limit);
}

/** Whether another post of the series fits this week: posts of the series in the last 7 days against the cap. */
export const guessSlotFree = (postedAts: number[], now: number): boolean => postedAts.filter((t) => now - t < 7 * 86_400_000 && t <= now).length < GUESS_PER_WEEK;

const k = (n: number): string => (n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : `${Math.round(n / 1000)}k`);
const rwf = (n: number): string => `RWF ${Math.round(n).toLocaleString('en-US')}`;
const homeWords = (h: Pick<GuessHome, 'area' | 'bedrooms'>): string => `${h.bedrooms ? `${h.bedrooms}-bedroom home` : 'Home'} in ${h.area}`;

/** Day 1: the home with no price, the question, the follow so the reveal reaches them. */
export function guessCaption(h: Pick<GuessHome, 'area' | 'bedrooms' | 'ref'>, whatsapp: string): string {
  return [
    `What is the rent? ${homeWords(h)}, Kigali. Guess in the comments 👇`,
    `💬 WhatsApp chat only (no calls): ${whatsapp} — send "${h.ref}"`,
    'Follow: the real rent is revealed tomorrow',
    '',
    '#kigali #houseforrent #inzuikodeshwa #guesstherent',
  ].join('\n');
}

/** Day 2: the broker's real ask, then the area range as a range ("similar homes in X rent 90k-190k, 10 homes"). */
export function revealCaption(h: Pick<GuessHome, 'area' | 'bedrooms' | 'ref' | 'priceMonth'>, range: { low: number; high: number; n: number } | null): string {
  const lines = [`The rent: ${rwf(h.priceMonth ?? 0)} a month. ${homeWords(h)}.`];
  if (range && range.n >= GUESS_MIN_HOMES && range.low > 0 && range.high >= range.low) {
    lines.push(`Similar homes in ${h.area} rent ${k(range.low)}-${k(range.high)}, ${range.n} homes.`);
  }
  lines.push(`Want to see it? WhatsApp "${h.ref}", the viewing is free.`, '', '#kigali #houseforrent #inzuikodeshwa #guesstherent');
  return lines.join('\n');
}
