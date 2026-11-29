/**
 * The numbers /monetize shows about the price model, read from the trainer's JSON (WaState `price-model:v1`).
 * Pure and defensive: any missing piece is null, and a model with no holdout numbers gives no card at all.
 */
export interface PricingCard {
  winner: string;
  /** Median absolute % error on the newest 20% (the time holdout), 0..1. */
  mdape: number;
  within20: number | null;
  /** Share of the holdout inside the 80% range, 0..1. */
  coverage80: number | null;
  rows: number;
  /** Largest sectors by homes in the model. */
  topAreas: { sector: string; n: number }[];
  trainedAt: string | null;
  monthsOfHistory: number | null;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function pricingCard(model: unknown, topN = 5): PricingCard | null {
  const m = obj(model);
  if (!m) return null;
  const winner = typeof m.winner === "string" ? m.winner : null;
  const test = obj(obj(obj(obj(m.metrics)?.models)?.[winner ?? ""])?.test);
  const mdape = num(test?.mdape);
  if (!winner || mdape == null) return null;
  const areas = Array.isArray(m.topAreas) ? m.topAreas : [];
  return {
    winner,
    mdape,
    within20: num(test?.within20),
    coverage80: num(test?.coverage80),
    rows: num(m.rows) ?? 0,
    topAreas: areas
      .map((a) => ({ sector: String(obj(a)?.sector ?? ""), n: num(obj(a)?.n) ?? 0 }))
      .filter((a) => a.sector && a.n > 0)
      .slice(0, topN),
    trainedAt: typeof m.createdAt === "string" ? m.createdAt : null,
    monthsOfHistory: num(obj(m.index)?.months_of_history),
  };
}
