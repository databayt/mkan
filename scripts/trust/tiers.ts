/**
 * Where every broker stands today: score, tier and what would lift them (read-only; `pnpm trust:tiers`).
 * The measures and thresholds are in src/lib/trust/broker-score-pure.ts; docs/engage.md has the maths.
 */
import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { loadBrokerRows } from "../../src/lib/trust/broker-stats";
import { nextLever } from "../../src/lib/trust/broker-score-pure";

config();
async function main() {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }), log: ["error"] });
  try {
    const rows = await loadBrokerRows(prisma);
    const count: Record<string, number> = { gold: 0, silver: 0, bronze: 0, unrated: 0 };
    for (const r of rows) count[r.result.tier ?? "unrated"]!++;
    console.log(`brokers with an ask in the last 90 days: ${rows.length}`);
    console.log(JSON.stringify(count));
    for (const r of [...rows].sort((a, b) => (b.result.score ?? -1) - (a.result.score ?? -1)).slice(0, 25)) {
      const s = r.stats;
      console.log(`${(r.result.tier ?? "unrated").padEnd(7)} ${String(r.result.score ?? "-").padStart(3)}  asked ${s.asked} answered ${s.answered} yes ${s.yes} taken ${s.yesThenTaken} reply ${s.replyMinutes ?? "-"}m rated ${s.ratingN}  lever ${nextLever(s, r.result)}  ${r.name}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
