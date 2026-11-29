/**
 * Price-study dataset (READ-ONLY): the monthly broker homes → one clean row each.
 *
 *   pnpm pricing:dataset   →  scripts/crm/.data/pricing/listings.csv  (+ report.json)
 *
 * Only SELECTs run. Cleaning rules and unit-type inference live in src/lib/pricing/clean-pure.ts and
 * unit-type-pure.ts (tested); this file only loads rows and writes the files.
 */
import { config } from "dotenv";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { cleanListings, toCsv, type RawListing } from "../../src/lib/pricing/clean-pure";

config();
export const PRICING_DATA_DIR = path.resolve(__dirname, "../crm/.data/pricing");

async function main() {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }), log: ["error"] });
  try {
    const raw = await prisma.$queryRaw<RawListing[]>`
      SELECT l.id, l.code, l."priceMonth", l.currency, l.bedrooms, l.bathrooms, l.furnished,
             l."propertyType"::text AS "propertyType", l.title, l.description, l."postedDate", l."createdAt",
             l.source::text AS source, l."lostReason", l."isPublished", l."hostId",
             loc.latitude AS lat, loc.longitude AS lng, loc.sector, loc.neighbourhood, loc."zoneKey"
      FROM "Listing" l JOIN "Location" loc ON loc.id = l."locationId"
      WHERE l."rentPeriod" = 'MONTHLY' AND l."priceMonth" IS NOT NULL`;
    const { rows, report } = cleanListings(raw);
    mkdirSync(PRICING_DATA_DIR, { recursive: true });
    writeFileSync(path.join(PRICING_DATA_DIR, "listings.csv"), toCsv(rows));
    writeFileSync(path.join(PRICING_DATA_DIR, "report.json"), JSON.stringify(report, null, 2));
    console.log(`[pricing:dataset] ${report.input} monthly rows → ${report.kept} clean`);
    for (const s of report.steps) console.log(`  - ${s.rule.padEnd(15)} dropped ${String(s.dropped).padStart(4)}  ${s.why}`);
    console.log(`  unit-type rules fired: ${JSON.stringify(report.typeRules)}; beds imputed ${report.bedsImputed}; USD converted ${report.usdConverted}`);
    const by: Record<string, number> = {};
    for (const r of rows) by[r.unitType] = (by[r.unitType] ?? 0) + 1;
    console.log("  by unit type:", JSON.stringify(by), " outliers flagged:", rows.filter((r) => r.outlier).length);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
