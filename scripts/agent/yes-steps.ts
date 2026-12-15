/**
 * Where each broker "available" answer of the last 14 days stopped on its way to a booked viewing
 * (reads only; never writes, never sends). Team and test phones are left out.
 *
 *   pnpm tsx --require ./scripts/agent/no-server-only.js scripts/agent/yes-steps.ts [--days=14]
 */
import { config } from "dotenv";
config({ override: true, quiet: true } as never);
process.env.PRISMA_QUIET ??= "1";

const DAYS = Number(process.argv.find((a) => a.startsWith("--days="))?.slice(7)) || 14;

async function main() {
  const { db } = await import("../../src/lib/db");
  const { Prisma } = await import("@prisma/client");
  const { REAL_PERSON } = await import("../../src/lib/monetize/team");
  const { loadViewingAsks } = await import("../../src/lib/monetize/viewing-asks");
  const from = new Date(Date.now() - DAYS * 86_400_000);
  const yes = await db.brokerRequest.findMany({
    where: { status: "AVAILABLE", OR: [{ respondedAt: { gte: from } }, { respondedAt: null, createdAt: { gte: from } }] },
    select: { id: true, taskId: true, listingId: true, respondedAt: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  const taskIds = [...new Set(yes.map((y) => y.taskId).filter((t): t is string => !!t))];
  const real = new Set(
    taskIds.length ? (await db.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT t.id FROM "AgentTask" t LEFT JOIN "AgentProfile" p ON p.id = t."profileId" WHERE t.id IN (${Prisma.join(taskIds)}) AND ${REAL_PERSON}`)).map((r) => r.id) : [],
  );
  const board = await loadViewingAsks();
  const open = new Map(board.open.map((r) => [`${r.listingId}`, r]));
  const visits = await db.listingVisit.findMany({ where: { taskId: { in: taskIds } }, select: { taskId: true, listingId: true, outcome: true, scheduledFor: true } }).catch(() => [] as never[]);
  const tally: Record<string, number> = {};
  for (const y of yes) {
    const at = (y.respondedAt ?? y.createdAt).toISOString().slice(0, 16);
    let step: string;
    if (!y.taskId) step = "no chat on the answer";
    else if (!real.has(y.taskId)) step = "team/test (left out)";
    else if ((visits as { taskId: string | null; listingId: number }[]).some((v) => v.taskId === y.taskId && v.listingId === y.listingId)) step = "BOOKED";
    else {
      const o = board.open.find((r) => r.listingId === y.listingId && r.taskId === y.taskId) ?? open.get(`${y.listingId}`);
      step = o ? `stop:${o.stop} next:${o.next}` : "not on the open board (older than the window or merged)";
    }
    tally[step] = (tally[step] ?? 0) + 1;
    console.log(`${at}Z K${y.listingId} chat ${y.taskId?.slice(-6) ?? "-"} → ${step}`);
  }
  console.log("\n", tally, "\nopen board rows:", board.open.length, board.open.map((r) => `K${r.listingId}:${r.stop}/${r.next}`).join(" "));
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
