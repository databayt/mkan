/**
 * The agency switch (agency-pure.ts): `pnpm wa:agency` lists it, `pnpm wa:agency on <broker id>` /
 * `off <broker id>` flips one broker. Off for every broker until a licence is paid and Abdout says so.
 * It touches only the WaState row `agency:on`; no message goes to anyone.
 */
async function main() {
  const { db } = await import("../../src/lib/db");
  const { AGENCY_KEY } = await import("../../src/components/agent/agency-pure");
  const [verb, id] = process.argv.slice(2);
  const row = await db.waState.findUnique({ where: { key: AGENCY_KEY } });
  const ids: string[] = Array.isArray((row?.value as { ids?: string[] } | null)?.ids) ? (row!.value as { ids: string[] }).ids : [];
  if ((verb === "on" || verb === "off") && id) {
    const broker = await db.broker.findUnique({ where: { id }, select: { id: true, name: true } });
    if (!broker) throw new Error(`no broker ${id}`);
    const next = verb === "on" ? [...new Set([...ids, id])] : ids.filter((x) => x !== id);
    await db.waState.upsert({ where: { key: AGENCY_KEY }, create: { key: AGENCY_KEY, value: { ids: next } }, update: { value: { ids: next } } });
    console.log(`agency mode ${verb} for ${id}; on for ${next.length} broker(s)`);
  } else {
    console.log(`agency mode is on for ${ids.length} broker(s): ${ids.join(", ") || "none"}`);
  }
  await db.$disconnect();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
