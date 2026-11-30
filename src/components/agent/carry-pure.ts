/**
 * Infer before asking (2026-11-30). A chat that came from a K-code, a TikTok video or an ad match already says what the
 * person wants: the home's area, size and rent. `carryOverBrief` turns that pinned home into the default brief so the
 * agent asks less. Pure; driver.ts reads the home, this decides what carries.
 *
 * The rent band is NOT the tenant's budget (ref-budget-pure.ts: a 350k home is not a 350k budget — "a figure that is a
 * budget is not a pick"). It is carried as an *assumed* band, only ever used to word a guess ("around 300K — right?"),
 * never written into `maxPrice`, so `budgetKnown` stays honest. What the tenant said always wins: carry-over fills
 * empty fields only.
 */
import type { Requirements } from "./requirements";

/** What a pinned home tells about the person's wish. */
export interface PinnedHome {
  district?: string | null;
  neighbourhood?: string | null;
  bedrooms?: number | null;
  /** The home's own monthly rent, RWF. */
  rent?: number | null;
}

export interface Assumed {
  /** Where the guess comes from: the home they came from. */
  from: "pinned-home";
  district?: string;
  neighbourhood?: string;
  bedrooms?: number;
  /** A band around the pinned rent (±15%), rounded to 10k: a guess to confirm, never a budget. */
  rentBand?: [number, number];
}

const round10k = (n: number) => Math.round(n / 10_000) * 10_000;

/** The band a rent suggests: 15% each way, to what a person would say. */
export function rentBandOf(rent: number | null | undefined): [number, number] | null {
  if (!rent || rent <= 0) return null;
  return [Math.max(10_000, round10k((rent * 85) / 100)), round10k((rent * 115) / 100)];
}

/**
 * The brief with a pinned home's area and size filled in where the tenant has said nothing, plus what stayed only an
 * assumption (the rent band). `requirements` is returned as a new object; null when nothing was pinned.
 */
export function carryOverBrief(r: Requirements, pinned: PinnedHome | null | undefined): { requirements: Requirements; assumed: Assumed | null } {
  if (!pinned) return { requirements: r, assumed: null };
  const next: Requirements = { ...r };
  const assumed: Assumed = { from: "pinned-home" };
  const district = pinned.district?.trim().toUpperCase();
  if (district && !r.district && !r.neighbourhood) {
    next.district = district as Requirements["district"];
    assumed.district = district;
  }
  const hood = pinned.neighbourhood?.trim();
  if (hood && !r.neighbourhood && !r.district && !r.neighbourhoods?.length) {
    next.neighbourhood = hood;
    assumed.neighbourhood = hood;
  }
  if (pinned.bedrooms != null && r.bedrooms == null) {
    next.bedrooms = pinned.bedrooms;
    assumed.bedrooms = pinned.bedrooms;
  }
  const band = r.maxPrice ? null : rentBandOf(pinned.rent);
  if (band) assumed.rentBand = band;
  const any = assumed.district || assumed.neighbourhood || assumed.bedrooms != null || assumed.rentBand;
  return { requirements: any ? next : r, assumed: any ? assumed : null };
}
