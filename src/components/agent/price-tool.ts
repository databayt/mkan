import "server-only";

/**
 * The chat's price check (docs/trust.md): "is 150k fair for this?" and the shortlist's "a good price for the
 * area". One source of numbers — priceCheck (src/lib/pricing) — and one way of speaking — price-say-pure.ts: a
 * ROUGH RANGE with the number of homes behind it, never "worth X" (the model's MdAPE is ~31%). The estimate
 * itself is not handed to the model, so the number guard can only ever let the range through.
 *
 * Hidden cleanly: no saved model, a nightly home, a failed read or a slow one all return "unavailable" and the
 * chat simply does not talk price. Nothing here writes.
 */
import { db } from "@/lib/db";
import { loadPriceModel, priceCheck, type PriceCheck } from "@/lib/pricing/price-check";
import type { PriceFeatures, PriceModel } from "@/lib/pricing/predict-pure";
import { canSay, isGoodPrice, kText, priceLine, rangeText, roundRange } from "@/lib/pricing/price-say-pure";
import type { UnitType } from "@/lib/pricing/unit-type-pure";
import type { Lang } from "./language";

export interface PriceNote {
  verdict: PriceCheck["verdict"];
  tooGood: boolean;
  /** Rounded fair range, RWF a month. */
  low: number;
  high: number;
  n: number;
  price: number | null;
}

const toNote = (c: PriceCheck): PriceNote | null => {
  if (!canSay(c)) return null;
  const r = roundRange(c.low, c.high);
  return { verdict: c.verdict, tooGood: c.tooGood, low: r.low, high: r.high, n: c.n, price: c.price };
};

/** A slow price read never holds a turn: it is dropped and the chat goes on without a price line. */
const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p, new Promise<null>((res) => setTimeout(() => res(null), ms))]);

/** The price check of each home on a shortlist, by id; empty when there is no model. */
export async function priceNotesFor(items: { id: number; cost: { period: string } }[], timeoutMs = 2_500): Promise<Map<number, PriceNote>> {
  const out = new Map<number, PriceNote>();
  try {
    const model = await loadPriceModel(db);
    if (!model) return out;
    const monthly = items.filter((s) => s.cost.period === "month");
    const checks = await withTimeout(Promise.all(monthly.map((s) => priceCheck(db, model, { listingId: s.id }).catch(() => null))), timeoutMs);
    monthly.forEach((s, i) => {
      const note = checks?.[i] ? toNote(checks[i]!) : null;
      if (note) out.set(s.id, note);
    });
  } catch {
    // No price talk this turn.
  }
  return out;
}

/** What a candidate's facts carry about its price: the range and n always, "good price" only for a real good_deal. */
export function noteFacts(n: PriceNote) {
  return {
    similar_homes_rent: rangeText(n.low, n.high),
    low_rwf: n.low,
    high_rwf: n.high,
    homes_behind_it: n.n,
    ...(n.verdict ? { price_vs_area: n.verdict } : {}),
    ...(isGoodPrice(n) ? { good_price_for_area: true } : {}),
    ...(n.tooGood ? { far_below_area: "so far below that the broker is asked why; never call it a deal" } : {}),
  };
}

const UNIT_OF_HOME_TYPE: Record<string, UnitType> = { apartment: "apartment", house: "house", room: "room", studio: "studio" };

/** A place the tenant named, found in the model's own area keys ("kimironko" → "gasabo/kimironko"). */
export function areaFeatures(model: PriceModel, area: string): Pick<PriceFeatures, "district" | "sector" | "neighbourhood"> | null {
  const norm = area.trim().toLowerCase().replace(/[^a-z]+/g, "");
  if (!norm) return null;
  const last = (k: string) => k.split("/").pop()!.replace(/[^a-z]+/g, "");
  const a = model.hedonic.area;
  const nb = Object.keys(a.neighbourhood).find((k) => last(k) === norm);
  if (nb) return { district: nb.split("/")[0]!, neighbourhood: nb };
  const sec = Object.keys(a.sector).find((k) => last(k) === norm);
  if (sec) return { district: sec.split("/")[0]!, sector: sec };
  const dist = Object.keys(a.district).find((k) => last(k) === norm);
  return dist ? { district: dist } : null;
}

export interface PriceToolArgs {
  /** A shown home (its id), or null when the tenant asks about a price in general. */
  home: { id: number; title: string; cost: { period: string; headline: number } } | null;
  /** The price asked about, RWF a month; a shown home's own rent when absent. */
  price: number | null;
  area?: string | null;
  bedrooms?: number | null;
  homeType?: string | null;
  lang: Lang;
}

/** The `price_check` tool's answer. Numbers: only the rounded range, n, and the price asked about. */
export async function priceToolResult(a: PriceToolArgs): Promise<Record<string, unknown>> {
  const unavailable = { unavailable: "the price check is not available right now: say you cannot check the price here, and offer the viewing" };
  let model: PriceModel | null;
  try {
    model = await loadPriceModel(db);
  } catch {
    return unavailable;
  }
  if (!model) return unavailable;
  let check: PriceCheck | null = null;
  try {
    if (a.home) {
      if (a.home.cost.period !== "month") return { unavailable: "that home is priced by the night: the price check covers monthly rents only" };
      check = await withTimeout(priceCheck(db, model, { listingId: a.home.id, ...(a.price ? { price: a.price } : {}) }), 4_000);
    } else if (a.area) {
      const place = areaFeatures(model, a.area);
      if (!place) return { unavailable: "that place is not in the price model: ask for a neighbourhood in Kigali or check a shown home" };
      const unitType = UNIT_OF_HOME_TYPE[a.homeType ?? ""] ?? (a.bedrooms === 0 ? "studio" : "apartment");
      check = await withTimeout(priceCheck(db, model, { features: { unitType, bedrooms: a.bedrooms ?? null, ...place }, ...(a.price ? { price: a.price } : {}) }), 4_000);
    } else {
      return { unavailable: "no home and no place to check: ask which home (or which neighbourhood and how many bedrooms)" };
    }
  } catch {
    return unavailable;
  }
  if (!check || !canSay(check)) return unavailable;
  const r = roundRange(check.low, check.high);
  const line = priceLine(a.lang, { ...check, price: check.price });
  return {
    ...(a.home ? { home: a.home.title } : {}),
    price_checked: check.price ? `${kText(check.price)} a month` : "no price given",
    similar_homes_rent: rangeText(r.low, r.high),
    low_rwf: r.low,
    high_rwf: r.high,
    homes_behind_it: check.n,
    verdict: check.verdict ?? "no price to judge",
    ...(check.tooGood ? { far_below_area: true } : {}),
    line_in_tenant_language: line,
    how_to_say_it:
      "Say it as the line does: a rough range and how many homes it rests on. It is a guide, not a valuation: never say a home is 'worth' an amount, never name any number outside this result, and never call a price a deal when far_below_area is set (tell them to ask the broker why).",
  };
}
