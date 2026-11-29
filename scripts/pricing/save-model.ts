/**
 * Writes the trained model JSON to WaState `price-model:v1` (upsert). A PROD WRITE: never run by the
 * build or the trainer without `--save`; Abdout runs it.
 */
import { config } from "dotenv";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { PRICE_MODEL_KEY } from "../../src/lib/pricing/price-check";

config();
async function main() {
  const value = JSON.parse(readFileSync(path.resolve(__dirname, "../crm/.data/pricing/model.json"), "utf8"));
  // The Worker needs coefficients, area effects, conformal q and metrics; the per-area stats stay (the card reads them).
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }), log: ["error"] });
  try {
    await prisma.waState.upsert({ where: { key: PRICE_MODEL_KEY }, create: { key: PRICE_MODEL_KEY, value }, update: { value } });
    console.log(`[pricing] saved ${PRICE_MODEL_KEY} (v${value.version}, ${value.rows} homes)`);
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
