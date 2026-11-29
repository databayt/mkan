/**
 * The price study's cleaning rules — pure, so each rule is testable and its drop count is reported.
 * `scripts/pricing/dataset.ts` loads the rows read-only and calls `cleanListings`; the counts it
 * returns are printed into docs/pricing.md.
 *
 * Order matters (a row is counted against the first rule that drops it):
 *   no-price → no-place → nightly-ad → non-residential → price-range-ad → for-sale → too-low → duplicate
 */
import { MAX_MONTHLY_RENT } from "@/lib/listing-gate-pure";
import { placeToken } from "@/lib/geo/place-token";
import { furnishedFromText, hasOwnGate, inferUnitType, type UnitType } from "./unit-type-pure";

/** RWF per USD for a USD-priced ad (fixed; the ad's own conversion was ~1,450 in Oct-Nov 2026). */
export const USD_TO_RWF = 1450;
/** A monthly rent below this is a daily rate, a deposit or a typo, not a home. */
export const MIN_MONTHLY_RENT = 15_000;
export const OUTLIER_Z = 2.5;

export interface RawListing {
  id: number;
  code: string | null;
  priceMonth: number | null;
  currency: string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  furnished: boolean | null;
  propertyType: string | null;
  title: string | null;
  description: string | null;
  postedDate: Date | string | null;
  createdAt: Date | string;
  source: string | null;
  lostReason: string | null;
  isPublished: boolean;
  hostId: string | null;
  lat: number | null;
  lng: number | null;
  sector: string | null;
  neighbourhood: string | null;
  zoneKey: string | null;
}

export interface CleanRow {
  id: number;
  code: string;
  title: string;
  price: number;
  logPrice: number;
  unitType: UnitType;
  unitRule: string;
  bedsStated: number | null;
  beds: number;
  baths: number;
  /** 1 furnished, 0 not, -1 not stated (its own level). */
  furnished: -1 | 0 | 1;
  ownGate: 0 | 1;
  source: "TIKTOK" | "WEB";
  district: string;
  sector: string;
  neighbourhood: string;
  lat: number;
  lng: number;
  /** ISO timestamp of the ad (posted date, else created). */
  at: string;
  lostReason: string;
  isPublished: 0 | 1;
  dupGroupSize: number;
  /** Robust z of ln(price) inside (unit type × beds); null when the cell has < 8 homes. */
  cellZ: number | null;
  outlier: 0 | 1;
  /** The ad's price was converted from USD. */
  usd: 0 | 1;
}

export interface CleanStep {
  rule: string;
  why: string;
  dropped: number;
}

export interface CleanReport {
  input: number;
  steps: CleanStep[];
  kept: number;
  usdConverted: number;
  typeRules: Record<string, number>;
  bedsImputed: number;
}

const toDate = (d: Date | string | null | undefined): Date | null => {
  if (!d) return null;
  const x = d instanceof Date ? d : new Date(d);
  return Number.isNaN(x.getTime()) ? null : x;
};

const NIGHTLY_AD = /\bairbnb\b|\bper night\b|\bnightly\b|\/\s*night\b|\bper day\b|\bdaily rate\b|\bshort[- ]stay\b/i;
/** A shop, office or store is not a home. */
const NON_RESIDENTIAL = /\b(?:shop|shops|office|offices|store|warehouse|boutique|commercial|restaurant|salon de coiffure|hall|stall|showroom|garage|land|plot|parcel)\b/i;
/** "rooms from 20k", "from 20k to 120k": a price band for several units, not one home's rent. */
const PRICE_RANGE_AD = /\bfrom\s+(?:rwf\s*)?[\d][\d,. ]*\s*k?\b|\brooms and apartments\b|\bprices? (?:start|from)\b/i;

export function districtOf(r: Pick<RawListing, "sector" | "neighbourhood" | "zoneKey">): string {
  const slug = r.sector ?? r.neighbourhood;
  if (slug) return slug.split("/")[0]!.toLowerCase();
  const z = (r.zoneKey ?? "").toLowerCase();
  const m = /kigali_(\w+)/.exec(z);
  return m ? m[1]! : "";
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  if (!n) return NaN;
  return n % 2 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2;
};

function bedsFromTitle(title: string | null): number | null {
  const m = /\b(\d{1,2})\s*-?\s*(?:bed(?:room)?s?|br)\b/i.exec(title ?? "");
  return m ? Number(m[1]) : null;
}

/** Same unit re-posted: cross-broker when the place is known, same broker otherwise; price within ~5%. */
export function dedupKey(r: { beds: number; unitType: string; district: string; sector: string; neighbourhood: string; price: number; hostId?: string | null }): string {
  const place = placeToken((r.neighbourhood || r.sector).split("/").pop() ?? "");
  const bucket = Math.round(Math.log(Math.max(r.price, 1)) / Math.log(1.05));
  const who = place ? place : `host:${r.hostId ?? "?"}`;
  return `${r.beds}|${r.unitType}|${r.district}|${who}|${bucket}`;
}

export function cleanListings(raw: RawListing[]): { rows: CleanRow[]; report: CleanReport } {
  const steps: CleanStep[] = [];
  const drop = (rule: string, why: string, n: number) => steps.push({ rule, why, dropped: n });
  let cur = raw;
  const filter = (rule: string, why: string, keep: (r: RawListing) => boolean) => {
    const next = cur.filter(keep);
    drop(rule, why, cur.length - next.length);
    cur = next;
  };

  filter("no-price", "no monthly price, or zero", (r) => r.priceMonth != null && r.priceMonth > 0);
  filter("no-place", "no usable latitude/longitude", (r) => r.lat != null && r.lng != null && Number.isFinite(r.lat) && Number.isFinite(r.lng) && !(r.lat === 0 && r.lng === 0));
  filter("nightly-ad", "the ad is a nightly / Airbnb-style stay filed as monthly", (r) => !NIGHTLY_AD.test(`${r.title ?? ""} ${(r.description ?? "").slice(0, 400)}`));
  filter("non-residential", "a shop, office, store, hall or plot of land, not a home", (r) => !NON_RESIDENTIAL.test(r.title ?? ""));
  filter("price-range-ad", 'a price band for several units ("rooms from 20k to 120k")', (r) => !PRICE_RANGE_AD.test(r.title ?? ""));
  const rwf = (r: RawListing) => (r.currency === "USD" ? r.priceMonth! * USD_TO_RWF : r.priceMonth!);
  filter("for-sale", `price above ${MAX_MONTHLY_RENT.toLocaleString("en")} RWF a month: a sale price read as rent`, (r) => rwf(r) <= MAX_MONTHLY_RENT);
  filter("too-low", `price below ${MIN_MONTHLY_RENT.toLocaleString("en")} RWF a month: a daily rate, a deposit or a typo`, (r) => rwf(r) >= MIN_MONTHLY_RENT);

  const typeRules: Record<string, number> = {};
  let usdConverted = 0;
  const staged = cur.map((r) => {
    const ut = inferUnitType({ title: r.title, description: r.description, propertyType: r.propertyType, bedrooms: r.bedrooms ?? bedsFromTitle(r.title) });
    typeRules[ut.rule.split(":")[0]!] = (typeRules[ut.rule.split(":")[0]!] ?? 0) + 1;
    const usd = r.currency === "USD";
    if (usd) usdConverted++;
    return { r, ut, usd, price: rwf(r), bedsStated: r.bedrooms ?? bedsFromTitle(r.title) };
  });

  // Typical beds / baths by unit type, from the homes that state them (imputes the missing).
  const bedsBy = new Map<string, number>();
  const bathsBy = new Map<string, number>();
  for (const t of new Set(staged.map((s) => s.ut.type))) {
    const b = staged.filter((s) => s.ut.type === t && s.bedsStated != null).map((s) => s.bedsStated!);
    bedsBy.set(t, b.length >= 5 ? Math.round(median(b)) : t === "house" ? 3 : t === "villa" ? 4 : 1);
    const ba = staged.filter((s) => s.ut.type === t && s.r.bathrooms != null).map((s) => s.r.bathrooms!);
    bathsBy.set(t, ba.length >= 5 ? Math.max(1, Math.round(median(ba))) : 1);
  }

  let rows: CleanRow[] = staged.map(({ r, ut, usd, price, bedsStated }) => {
    const district = districtOf(r);
    const at = toDate(r.postedDate) ?? toDate(r.createdAt)!;
    const furn = r.furnished ?? furnishedFromText(r);
    return {
      id: r.id,
      code: r.code ?? "",
      title: (r.title ?? "").replace(/\s+/g, " ").trim(),
      price: Math.round(price),
      logPrice: Math.log(price),
      unitType: ut.type,
      unitRule: ut.rule,
      bedsStated,
      beds: Math.min(8, bedsStated ?? bedsBy.get(ut.type) ?? 1),
      baths: Math.min(6, r.bathrooms ?? bathsBy.get(ut.type) ?? 1),
      furnished: furn == null ? -1 : furn ? 1 : 0,
      ownGate: hasOwnGate(r) ? 1 : 0,
      source: r.source === "WEB" ? "WEB" : "TIKTOK",
      district,
      sector: r.sector ?? "",
      neighbourhood: r.neighbourhood ?? "",
      lat: r.lat!,
      lng: r.lng!,
      at: at.toISOString(),
      lostReason: r.lostReason ?? "",
      isPublished: r.isPublished ? 1 : 0,
      dupGroupSize: 1,
      cellZ: null,
      outlier: 0,
      usd: usd ? 1 : 0,
      _host: r.hostId,
    } as CleanRow & { _host: string | null };
  });

  // Duplicates: keep the newest ad of each group.
  const groups = new Map<string, (CleanRow & { _host: string | null })[]>();
  for (const x of rows as (CleanRow & { _host: string | null })[]) {
    const k = dedupKey({ ...x, hostId: x._host });
    const a = groups.get(k);
    if (a) a.push(x);
    else groups.set(k, [x]);
  }
  const kept: CleanRow[] = [];
  for (const g of groups.values()) {
    g.sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id);
    const best = g[0]!;
    best.dupGroupSize = g.length;
    kept.push(best);
  }
  drop("duplicate", "the same home re-posted (same beds, type, district, place, price within ~5%): newest kept", rows.length - kept.length);
  rows = kept.sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id);
  for (const r of rows) delete (r as Partial<CleanRow & { _host: unknown }>)._host;

  // Outlier flag: robust z of ln(price) inside (unit type × beds). Flagged, never deleted.
  const cells = new Map<string, CleanRow[]>();
  for (const r of rows) {
    const k = `${r.unitType}|${Math.min(r.beds, 5)}`;
    const a = cells.get(k);
    if (a) a.push(r);
    else cells.set(k, [r]);
  }
  for (const a of cells.values()) {
    if (a.length < 8) continue;
    const m = median(a.map((x) => x.logPrice));
    const mad = Math.max(0.25, 1.4826 * median(a.map((x) => Math.abs(x.logPrice - m))));
    for (const x of a) {
      x.cellZ = Math.round(((x.logPrice - m) / mad) * 1000) / 1000;
      x.outlier = Math.abs(x.cellZ) > OUTLIER_Z ? 1 : 0;
    }
  }

  return {
    rows,
    report: {
      input: raw.length,
      steps,
      kept: rows.length,
      usdConverted,
      typeRules,
      bedsImputed: rows.filter((r) => r.bedsStated == null).length,
    },
  };
}

export const CSV_COLUMNS = [
  "id", "code", "title", "price", "logPrice", "unitType", "unitRule", "bedsStated", "beds", "baths", "furnished", "ownGate",
  "source", "district", "sector", "neighbourhood", "lat", "lng", "at", "lostReason", "isPublished", "dupGroupSize", "cellZ", "outlier", "usd",
] as const;

const cell = (v: unknown): string => {
  if (v == null) return "";
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(rows: CleanRow[]): string {
  const out = [CSV_COLUMNS.join(",")];
  for (const r of rows) out.push(CSV_COLUMNS.map((c) => cell((r as unknown as Record<string, unknown>)[c])).join(","));
  return out.join("\n") + "\n";
}

/** Does the ad text pass the same text rules the dataset applies (not nightly, not a price band)? */
export function passesTextRules(title: string | null | undefined, description: string | null | undefined): boolean {
  return !NIGHTLY_AD.test(`${title ?? ""} ${(description ?? "").slice(0, 400)}`) && !PRICE_RANGE_AD.test(title ?? "") && !NON_RESIDENTIAL.test(title ?? "");
}
