/**
 * Worked examples for docs/pricing.md (READ-ONLY): the K6972 price check with its comparables, a
 * parity check of predict-pure.ts against the Python fit, and the lowest-z homes.
 *   pnpm pricing:report [listingId=6972]
 */
import { config } from "dotenv";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { priceCheck } from "../../src/lib/pricing/price-check";
import { predictHedonicLog, type PriceModel } from "../../src/lib/pricing/predict-pure";
import type { UnitType } from "../../src/lib/pricing/unit-type-pure";

config();
const DIR = path.resolve(__dirname, "../crm/.data/pricing");
const rwf = (n: number) => Math.round(n).toLocaleString("en");

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let cur: string[] = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (q) {
      if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c;
    } else if (c === '"') q = true;
    else if (c === ",") { cur.push(f); f = ""; }
    else if (c === "\n") { cur.push(f); rows.push(cur); cur = []; f = ""; }
    else f += c;
  }
  const head = rows.shift()!;
  return rows.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]!])));
}

async function main() {
  const id = Number(process.argv[2] ?? 6972);
  const model = JSON.parse(readFileSync(path.join(DIR, "model.json"), "utf8")) as PriceModel;
  const scored = parseCsv(readFileSync(path.join(DIR, "scored.csv"), "utf8"));

  // parity: TypeScript hedonic vs the Python final fit, every home
  let worst = 0;
  for (const r of scored) {
    // scored.csv has no furnishing / source columns: parity is checked from listings.csv
  }
  const listings = parseCsv(readFileSync(path.join(DIR, "listings.csv"), "utf8"));
  const byId = new Map(scored.map((r) => [r.id, r]));
  for (const l of listings) {
    const s = byId.get(l.id);
    if (!s) continue;
    const p = predictHedonicLog(model, {
      unitType: l.unitType as UnitType, bedrooms: Number(l.beds), bathrooms: Number(l.baths),
      furnished: l.furnished === "1" ? true : l.furnished === "0" ? false : null, ownGate: l.ownGate === "1", source: l.source,
      district: l.district, sector: l.sector, neighbourhood: l.neighbourhood,
    });
    worst = Math.max(worst, Math.abs(Math.exp(p.log) / Number(s.hedFinal) - 1));
  }
  console.log(`parity: max relative gap TS vs Python hedonic over ${listings.length} homes = ${(worst * 100).toFixed(4)}%`);

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }), log: ["error"] });
  try {
    const c = await priceCheck(prisma, model, { listingId: id });
    if (!c) return console.log("no such listing");
    console.log(`\n## listing ${id}: type ${c.unitType}, price ${c.price}, estimate ${rwf(c.estimate)} (${rwf(c.low)}-${rwf(c.high)}), method ${c.method}, n ${c.n}, area ${c.areaLevel}, hedonic ${rwf(c.hedonic)}, comps median ${c.comparablesMedian ? rwf(c.comparablesMedian) : "-"}, z ${c.z?.toFixed(2)}, verdict ${c.verdict}, tooGood ${c.tooGood}`);
    console.log("| ref | title | km | age (d) | beds | price |\n|---|---|---|---|---|---|");
    for (const x of c.comparables) console.log(`| ${x.code || "#" + x.id} | ${x.title} | ${x.km.toFixed(2)} | ${Math.round(x.ageDays)} | ${x.bedrooms ?? "-"} | ${rwf(x.price)} |`);
  } finally {
    await prisma.$disconnect();
  }
  console.log("\n## 10 lowest z");
  console.log("| ref | title | type | price | estimate | z |\n|---|---|---|---|---|---|");
  for (const r of [...scored].sort((a, b) => Number(a.z) - Number(b.z)).slice(0, 10))
    console.log(`| ${r.code || "#" + r.id} | ${r.title} | ${r.unitType} | ${rwf(Number(r.price))} | ${rwf(Number(r.est))} | ${r.z} |`);
}
main().catch((e) => { console.error(e); process.exit(1); });
