/**
 * Scam and bait score for one home — pure, so every signal and weight is testable. docs/scam.md explains each.
 *
 *   score = min(100, Σ points of the signals that fire)        (a capped weighted sum)
 *
 * Each signal contributes at most its weight (table below). No single signal reaches PULL (70): the
 * price alone tops out at 55, so a home leaves /find only when two independent kinds of evidence agree.
 * Price alone never calls a scam; engagement counts only beside a low price.
 *
 *   signal            fires when                                              points
 *   price             z <= -1 / -2 / -3 / -4 (priceCheck z)                    8 / 25 / 45 / 55
 *   placeholder       asks a round price that many ads share (20,000)          20
 *   engagement        robust z of log views or like-rate >= 2, AND z_price<=-1  up to 20 (x0.5 if only mildly cheap)
 *   duplicate_media   same cover dHash (Hamming <= 6) under another broker      35 (+10 if 3+ others)
 *   contact_shared    one phone behind >= 3 handles (2 handles: 8)              20
 *   new_handle        broker handle first seen < 7 days ago                     10
 *   pay_first         text asks for money before a viewing                      50
 *   bait_switch       broker's yes -> "taken" within 96 h, >= 3 yeses seen      30 (rate >= .5) / 15 (>= .34)
 *   bait_other        "taken, but I have another" on >= half of >= 3 takens     10
 */

export const PULL_AT = 70;
export const UNVERIFIED_AT = 40;
export const DUP_MAX_HAMMING = 6;
export const BAIT_WINDOW_HOURS = 96;
export const BAIT_MIN_SAMPLE = 3;
export const NEW_HANDLE_DAYS = 7;

export type RiskCode =
  | "price" | "placeholder" | "engagement" | "duplicate_media" | "contact_shared"
  | "new_handle" | "pay_first" | "bait_switch" | "bait_other";

export interface RiskReason { code: RiskCode; points: number; detail: string }
export interface RiskScore { score: number; reasons: RiskReason[]; action: RiskAction }
export type RiskAction = "pull" | "unverified" | "ok";

/** Points per price tier, by z of (ln price − ln estimate) / sigma. */
export const PRICE_TIERS: Array<{ z: number; points: number }> = [
  { z: -4, points: 55 }, { z: -3, points: 45 }, { z: -2, points: 25 }, { z: -1, points: 8 },
];
export const WEIGHTS = {
  placeholder: 20, engagementMax: 20, duplicate: 35, duplicateMany: 10, sharedPhone3: 20, sharedPhone2: 8,
  newHandle: 10, payFirst: 50, baitHigh: 30, baitMid: 15, baitOther: 10,
} as const;

export interface EngagementInput {
  views: number | null;
  likes: number | null;
  baseline: EngagementBaseline | null;
}
/** Median and MAD of log(views + 1) and of like-rate (likes / views) over the account's (or the page's) posts. */
export interface EngagementBaseline { n: number; medLogViews: number; madLogViews: number; medLikeRate: number; madLikeRate: number }

export interface BaitStats {
  /** Availability yeses seen for this broker's homes. */
  yeses: number;
  /** Of those, how many flipped to "taken" within BAIT_WINDOW_HOURS. */
  flipped: number;
  /** "taken" answers seen, and how many of them offered another home. */
  takens: number;
  takenWithOther: number;
}

export interface RiskInput {
  title?: string | null;
  description?: string | null;
  price: number | null;
  /** priceCheck().z (null = no model, no estimate). */
  priceZ: number | null;
  /** The ask is a placeholder price (see placeholderPrices). */
  placeholder?: boolean;
  engagement?: EngagementInput | null;
  /** Other homes with a near-identical cover, under a different broker. */
  dupOtherBrokers?: number;
  /** Distinct broker handles that share one of this home's phone numbers (including its own). */
  phoneHandles?: number;
  /** Days since the broker handle's first listing (null = unknown). */
  handleAgeDays?: number | null;
  bait?: BaitStats | null;
}

// ── helpers ────────────────────────────────────────────────────────────────

export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}
export function mad(xs: number[], med = median(xs)): number {
  return median(xs.map((x) => Math.abs(x - med)));
}
/** Robust z: 0.6745 (x − median) / MAD, with a floor on MAD so a flat baseline cannot make every post an outlier. */
export function robustZ(x: number, med: number, madv: number, floor = 0.1): number {
  return (0.6745 * (x - med)) / Math.max(madv, floor);
}

export function engagementBaseline(posts: Array<{ views: number | null; likes: number | null }>): EngagementBaseline | null {
  const ok = posts.filter((p) => p.views != null && p.views > 0 && p.likes != null);
  if (ok.length < 5) return null;
  const lv = ok.map((p) => Math.log((p.views as number) + 1));
  const lr = ok.map((p) => (p.likes as number) / (p.views as number));
  const ml = median(lv), mr = median(lr);
  return { n: ok.length, medLogViews: ml, madLogViews: mad(lv, ml), medLikeRate: mr, madLikeRate: mad(lr, mr) };
}

export function engagementZ(e: EngagementInput): { zViews: number; zRate: number } | null {
  const b = e.baseline;
  if (!b || e.views == null || e.views <= 0 || e.likes == null) return null;
  return {
    zViews: robustZ(Math.log(e.views + 1), b.medLogViews, b.madLogViews),
    zRate: robustZ(e.likes / e.views, b.medLikeRate, b.madLikeRate, 0.005),
  };
}

/**
 * Prices that many ads share and look typed to fill a box: a multiple of 5,000, asked by at least
 * `minCount` homes and at least `minShare` of all homes at or below `ceiling` RWF.
 */
export function placeholderPrices(prices: number[], o: { minCount?: number; ceiling?: number; minShare?: number } = {}): Set<number> {
  const { minCount = 8, ceiling = 30_000, minShare = 0.04 } = o;
  const low = prices.filter((p) => p > 0 && p <= ceiling);
  const count = new Map<number, number>();
  for (const p of low) count.set(p, (count.get(p) ?? 0) + 1);
  const out = new Set<number>();
  for (const [p, n] of count) if (p % 5_000 === 0 && n >= minCount && n / Math.max(1, low.length) >= minShare) out.add(p);
  return out;
}

// ── text ───────────────────────────────────────────────────────────────────

/** Money asked before the tenant has seen the home, en / rw / fr / sw. Plain "deposit" alone is normal and does not match. */
const PAY_FIRST: Array<[string, RegExp]> = [
  ["send money", /\bsend(?:ing)?\s+(?:the\s+|some\s+)?(?:money|cash|momo|mobile money|deposit|fee)\b/],
  ["deposit before", /\b(?:deposit|advance|booking fee|reservation fee)\b[^.\n]{0,25}\bbefore\b[^.\n]{0,20}\b(?:view|visit|see|seeing|viewing|moving)/],
  ["pay before", /\bpay(?:ment)?\s+(?:first|before|in advance|upfront|up front)\b/],
  ["momo first", /\b(?:momo|mobile money|airtel money|mtn)\s+(?:first|before|deposit)\b/],
  ["reserve with", /\b(?:reserve|book|secure)\s+(?:it\s+|the (?:house|home|room)\s+)?(?:with|by paying|by sending)\b/],
  ["pay to reserve", /\bpay\b[^.\n]{0,20}\bto\s+(?:reserve|book|secure|hold)\b/],
  ["rw: ohereza amafaranga mbere", /\b(?:ohereza|ohereje|tanga|tumira)\s+(?:amafaranga|avansi|avance)\b[^.\n]{0,25}\bmbere\b|\bamafaranga\s+mbere\s+yo\b|\b(?:kwishyura|ishyura)\s+mbere\b/],
  ["fr: payer avant", /\b(?:payer|paiement|versez|verser|envoyer? l'argent|avance|acompte)\b[^.\n]{0,25}\bavant\b|\bpayez\s+d'abord\b|\bréserver?\s+avec\b/],
  ["sw: tuma pesa", /\b(?:tuma|weka|lipa)\s+pesa\b|\blipa\s+kwanza\b|\bmalipo\s+kabla\b/],
];

export function payFirstHits(...texts: Array<string | null | undefined>): string[] {
  const t = texts.filter(Boolean).join("\n").toLowerCase().replace(/[’`]/g, "'");
  return PAY_FIRST.filter(([, re]) => re.test(t)).map(([name]) => name);
}

// ── perceptual hash (dHash, 64-bit) ────────────────────────────────────────

/** dHash from a 9x8 greyscale grid (72 bytes, row-major): bit = left pixel brighter than its right neighbour. Hex, 16 chars. */
export function dHashFromGrey(px: ArrayLike<number>): string {
  let hex = "";
  let nib = 0;
  let bits = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      nib = (nib << 1) | ((px[y * 9 + x] ?? 0) > (px[y * 9 + x + 1] ?? 0) ? 1 : 0);
      if (++bits === 4) { hex += nib.toString(16); nib = 0; bits = 0; }
    }
  }
  return hex;
}
export function hamming(a: string, b: string): number {
  let d = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    let x = parseInt(a[i] ?? "0", 16) ^ parseInt(b[i] ?? "0", 16);
    while (x) { d += x & 1; x >>= 1; }
  }
  return d;
}

export interface DupHome { id: number; hash: string | null; broker: string | null; price: number | null; area: string | null; phones?: readonly string[] }
/** For each home, the other homes with a near-identical cover under a different broker. Brokers unknown count as different. */
export function findDuplicates(homes: DupHome[], maxHamming = DUP_MAX_HAMMING): Map<number, Array<{ id: number; distance: number }>> {
  const out = new Map<number, Array<{ id: number; distance: number }>>();
  const hashed = homes.filter((h) => h.hash);
  // bucket by the first 4 hex chars of two halves: a pigeonhole filter, hamming <= 6 over 64 bits leaves one of 8 bytes identical
  for (let i = 0; i < hashed.length; i++) {
    for (let j = i + 1; j < hashed.length; j++) {
      const a = hashed[i]!, b = hashed[j]!;
      const d = hamming(a.hash as string, b.hash as string);
      if (d > maxHamming) continue;
      // One agency under several handles shares a phone: its own photos on its own accounts are not a copy.
      const samePhone = !!a.phones?.length && !!b.phones?.some((p) => a.phones!.includes(p));
      const sameBroker = (a.broker != null && a.broker === b.broker) || samePhone;
      // The same flat with several agents (common in Kigali) is a re-listing, not a copy: same area and a price
      // within 15%. The scam pattern is a copied photo with a much lower price or another area.
      const close = a.price != null && b.price != null && Math.abs(a.price - b.price) <= 0.15 * Math.max(a.price, b.price);
      const sameEverything = a.area === b.area && (a.price === b.price || close);
      if (sameBroker || sameEverything) continue; // one broker re-posting the same home is not a scam
      for (const [x, y] of [[a, b], [b, a]] as const) out.set(x.id, [...(out.get(x.id) ?? []), { id: y.id, distance: d }]);
    }
  }
  return out;
}

// ── bait and switch ────────────────────────────────────────────────────────

export interface AvailabilityEvent { listingId: number; answer: "yes" | "taken" | "other"; at: number; offeredOther?: boolean }
/** Per-broker tallies. `homesOf` maps a listing to its broker key; events are broker_replied rows (confirmed / rented). */
export function baitByBroker(events: AvailabilityEvent[], homesOf: Map<number, string>): Map<string, BaitStats> {
  const byListing = new Map<number, AvailabilityEvent[]>();
  for (const e of events) byListing.set(e.listingId, [...(byListing.get(e.listingId) ?? []), e]);
  const out = new Map<string, BaitStats>();
  for (const [listingId, evs] of byListing) {
    const broker = homesOf.get(listingId);
    if (!broker) continue;
    const s = out.get(broker) ?? { yeses: 0, flipped: 0, takens: 0, takenWithOther: 0 };
    const sorted = [...evs].sort((a, b) => a.at - b.at);
    const firstYes = sorted.find((e) => e.answer === "yes");
    if (firstYes) {
      s.yeses++;
      const taken = sorted.find((e) => e.answer === "taken" && e.at > firstYes.at);
      if (taken && taken.at - firstYes.at <= BAIT_WINDOW_HOURS * 3_600_000) s.flipped++;
    }
    const takens = sorted.filter((e) => e.answer === "taken");
    if (takens.length) {
      s.takens++;
      if (takens.some((e) => e.offeredOther)) s.takenWithOther++;
    }
    out.set(broker, s);
  }
  return out;
}

// ── score ──────────────────────────────────────────────────────────────────

export function priceTier(z: number | null): number {
  if (z == null) return 0;
  for (const t of PRICE_TIERS) if (z <= t.z) return t.points;
  return 0;
}

export function riskAction(score: number): RiskAction {
  return score >= PULL_AT ? "pull" : score >= UNVERIFIED_AT ? "unverified" : "ok";
}

export function scoreRisk(i: RiskInput): RiskScore {
  const reasons: RiskReason[] = [];
  const add = (code: RiskCode, points: number, detail: string) => { if (points > 0) reasons.push({ code, points, detail }); };

  // A placeholder ask ("rooms from 20k") is not the home's price, so it is not "too cheap" either: counting both
  // pulled real teaser ads as scams (14 of the top 15 on 2026-11-29). It scores once, as a placeholder.
  const placeholder = !!(i.placeholder && i.price);
  const pp = placeholder ? 0 : priceTier(i.priceZ);
  if (pp) add("price", pp, `price z ${i.priceZ!.toFixed(2)} vs similar homes`);
  if (placeholder) add("placeholder", WEIGHTS.placeholder, `asks ${i.price!.toLocaleString("en")} — a price many ads share`);

  // engagement counts only beside a real low price (cheap homes go viral honestly)
  if (!placeholder && i.engagement && i.priceZ != null && i.priceZ <= -1) {
    const z = engagementZ(i.engagement);
    if (z) {
      const top = Math.max(z.zViews, z.zRate);
      if (top >= 2) {
        const gate = i.priceZ <= -2 ? 1 : 0.5;
        const pts = Math.round(Math.min(1, (top - 2) / 3 + 0.25) * WEIGHTS.engagementMax * gate);
        add("engagement", pts, `views z ${z.zViews.toFixed(1)}, like-rate z ${z.zRate.toFixed(1)} against its own posts`);
      }
    }
  }

  if ((i.dupOtherBrokers ?? 0) > 0) {
    const n = i.dupOtherBrokers as number;
    add("duplicate_media", WEIGHTS.duplicate + (n >= 3 ? WEIGHTS.duplicateMany : 0), `cover photo also on ${n} home${n > 1 ? "s" : ""} of other brokers`);
  }

  if ((i.phoneHandles ?? 0) >= 3) add("contact_shared", WEIGHTS.sharedPhone3, `one phone behind ${i.phoneHandles} handles`);
  else if (i.phoneHandles === 2) add("contact_shared", WEIGHTS.sharedPhone2, "one phone behind 2 handles");
  if (i.handleAgeDays != null && i.handleAgeDays < NEW_HANDLE_DAYS) add("new_handle", WEIGHTS.newHandle, `broker handle first seen ${Math.max(0, Math.round(i.handleAgeDays))} days ago`);

  const hits = payFirstHits(i.title, i.description);
  if (hits.length) add("pay_first", WEIGHTS.payFirst, `asks for money before a viewing (${hits.join(", ")})`);

  const b = i.bait;
  if (b && b.yeses >= BAIT_MIN_SAMPLE) {
    const rate = b.flipped / b.yeses;
    if (rate >= 0.5) add("bait_switch", WEIGHTS.baitHigh, `${b.flipped} of ${b.yeses} broker yeses turned "taken" within ${BAIT_WINDOW_HOURS} h`);
    else if (rate >= 0.34) add("bait_switch", WEIGHTS.baitMid, `${b.flipped} of ${b.yeses} broker yeses turned "taken" within ${BAIT_WINDOW_HOURS} h`);
  }
  if (b && b.takens >= BAIT_MIN_SAMPLE && b.takenWithOther / b.takens >= 0.5) {
    add("bait_other", WEIGHTS.baitOther, `${b.takenWithOther} of ${b.takens} "taken" answers came with another home`);
  }

  const score = Math.min(100, reasons.reduce((s, r) => s + r.points, 0));
  reasons.sort((x, y) => y.points - x.points);
  return { score, reasons, action: riskAction(score) };
}

// ── labels → logistic regression ───────────────────────────────────────────

export const SIGNAL_ORDER: RiskCode[] = ["price", "placeholder", "engagement", "duplicate_media", "contact_shared", "new_handle", "pay_first", "bait_switch", "bait_other"];
export const MIN_LABELS = 30;

/** The fired signals as a 0/1 vector in SIGNAL_ORDER (points > 0). */
export function signalVector(reasons: RiskReason[]): number[] {
  const fired = new Set(reasons.map((r) => r.code));
  return SIGNAL_ORDER.map((c) => (fired.has(c) ? 1 : 0));
}

/** L2-regularised logistic regression by batch gradient descent. Returns [bias, ...weights]. */
export function fitLogistic(X: number[][], y: number[], o: { lr?: number; epochs?: number; l2?: number } = {}): number[] {
  const { lr = 0.3, epochs = 3000, l2 = 0.05 } = o;
  const d = X[0]?.length ?? 0;
  const w: number[] = new Array(d + 1).fill(0);
  for (let e = 0; e < epochs; e++) {
    const g: number[] = new Array(d + 1).fill(0);
    for (let i = 0; i < X.length; i++) {
      const row = X[i] as number[];
      const err = predictLogistic(w, row) - (y[i] as number);
      g[0] = (g[0] as number) + err;
      for (let k = 0; k < d; k++) g[k + 1] = (g[k + 1] as number) + err * (row[k] as number);
    }
    for (let k = 0; k <= d; k++) w[k] = (w[k] as number) - lr * ((g[k] as number) / X.length + (k ? l2 * (w[k] as number) : 0));
  }
  return w;
}
export function predictLogistic(w: number[], x: number[]): number {
  let z = w[0] ?? 0;
  for (let k = 0; k < x.length; k++) z += (x[k] ?? 0) * (w[k + 1] ?? 0);
  return 1 / (1 + Math.exp(-z));
}
export function precisionRecall(pred: boolean[], truth: boolean[]): { precision: number | null; recall: number | null; tp: number; fp: number; fn: number } {
  let tp = 0, fp = 0, fn = 0;
  pred.forEach((p, i) => { if (p && truth[i]) tp++; else if (p) fp++; else if (truth[i]) fn++; });
  return { precision: tp + fp ? tp / (tp + fp) : null, recall: tp + fn ? tp / (tp + fn) : null, tp, fp, fn };
}
