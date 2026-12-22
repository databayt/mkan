/** What monthly homes ask, by bedrooms, for all Kigali and for each area. Pure: rows in, figures out. */
export interface RentRow {
  zone: string;
  bedrooms: number;
  rent: number;
}
export interface RentRange {
  count: number;
  low: number;
  middle: number;
  high: number;
}
/** Keyed by number of bedrooms. */
export type RentsByBedrooms = Partial<Record<number, RentRange>>;
export interface AreaRents {
  all: RentsByBedrooms;
  areas: { zone: string; rents: RentsByBedrooms }[];
}

export const BEDROOM_CHOICES = [1, 2, 3, 4, 5] as const;
/** Fewer homes than this say nothing about an area. */
export const MIN_HOMES = 5;

/** The value a share `q` of the way through sorted numbers, between neighbours when it falls between two. */
export function quantile(sorted: number[], q: number): number {
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}

const round = (n: number) => Math.round(n / 10_000) * 10_000;

function ranges(rows: RentRow[]): RentsByBedrooms {
  const out: RentsByBedrooms = {};
  for (const b of BEDROOM_CHOICES) {
    const rents = rows.filter((r) => r.bedrooms === b).map((r) => r.rent).sort((x, y) => x - y);
    if (rents.length < MIN_HOMES) continue;
    out[b] = { count: rents.length, low: round(quantile(rents, 0.25)), middle: round(quantile(rents, 0.5)), high: round(quantile(rents, 0.75)) };
  }
  return out;
}

export function areaRents(rows: RentRow[]): AreaRents {
  const byZone = new Map<string, RentRow[]>();
  for (const r of rows) byZone.set(r.zone, [...(byZone.get(r.zone) ?? []), r]);
  return {
    all: ranges(rows),
    areas: [...byZone]
      .map(([zone, own]) => ({ zone, rents: ranges(own) }))
      .filter((a) => Object.keys(a.rents).length > 0)
      .sort((a, b) => a.zone.localeCompare(b.zone)),
  };
}
