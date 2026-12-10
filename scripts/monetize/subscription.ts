/**
 * Brokers who pay monthly (docs/broker-subscription.md; src/components/agent/subscription.ts).
 *
 *   pnpm sub list                                     who subscribes, until when, tenants sent
 *   pnpm sub preview                                  the tenant each subscriber would get now (writes nothing)
 *   pnpm sub add --broker=<id or phone> --zones=remera,kimironko    their yes: the free month starts
 *   pnpm sub pay --broker=<id or phone> --amount=20000|50000 --ref=<MoMo transaction id>
 *                                                     money received → /monetize, new end date, receipt
 *   pnpm sub free --broker=<id or phone> [--months=1]   the guarantee: under 3 tenants in a paid month
 *   pnpm sub cancel --broker=<id or phone>
 *   pnpm sub sends on|off|status                      may the line message subscribers (needs broker sends gated too)
 */
import { config } from "dotenv";
config({ override: true });

import { refuseUnattended } from "../unattended";

const args = process.argv.slice(2);
const arg = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const [cmd = "list", word] = args.filter((a) => !a.startsWith("--"));

if (["add", "pay", "free", "cancel"].includes(cmd)) refuseUnattended("recording a broker's subscription or money");
if (cmd === "sends" && word === "on") refuseUnattended("turning messages to paying brokers on");

async function main() {
  const { db } = await import("../../src/lib/db");
  const sub = await import("../../src/components/agent/subscription");
  const pure = await import("../../src/lib/monetize/subscription-pure");
  const { zoneNamed, KIGALI_ZONE_BY_SLUG } = await import("../../src/lib/geo/kigali-zones");
  const broker = () => {
    const key = arg("broker")?.trim();
    if (!key) throw new Error("--broker=<broker id or phone> is required");
    return sub.findBroker(key);
  };
  try {
    if (cmd === "add") {
      const zones = (arg("zones") ?? "").split(",").map((z) => z.trim()).filter(Boolean).map((z) => {
        const slug = KIGALI_ZONE_BY_SLUG.get(z)?.slug ?? zoneNamed(z)?.slug;
        if (!slug) throw new Error(`not a Kigali zone: ${z}`);
        return slug;
      });
      const b = await broker();
      const s = await sub.subscribe(b.id, zones);
      console.log(`${b.name}: ${s.zoneSlugs.join(", ")} — ${pure.subState(s, new Date())} until ${pure.dateLabel(pure.endsAt(s))}`);
    } else if (cmd === "pay") {
      const b = await broker();
      const res = await sub.recordPayment({ brokerId: b.id, amountRwf: Number(arg("amount")), ref: arg("ref") ?? "" });
      console.log(`recorded · receipt ${res.number} · paid until ${pure.dateLabel(res.until)}\n\n${res.receipt}\n`);
      if (res.queued) console.log("receipt queued on WhatsApp");
      else if (res.phone) {
        const { waLink } = await import("../crm/public-links");
        console.log(`not sent by the line — send it yourself: ${waLink(res.phone, res.receipt)}`);
      } else console.log("no phone on this broker — send the receipt yourself");
    } else if (cmd === "free") {
      const b = await broker();
      const s = await sub.giveMonths(b.id, Number(arg("months") ?? 1));
      console.log(`${b.name}: now until ${pure.dateLabel(pure.endsAt(s))}`);
    } else if (cmd === "cancel") {
      const b = await broker();
      await sub.cancelSubscription(b.id);
      console.log(`${b.name}: cancelled`);
    } else if (cmd === "sends") {
      if (word === "on" || word === "off") await sub.setSubscriptionSends(word === "on");
      console.log(`subscription messages: ${(await sub.subscriptionSendsOn()) ? "on" : "off"}`);
    } else if (cmd === "preview") {
      const matches = await sub.matchLeads();
      if (!matches.length) console.log("no lead to send now");
      for (const m of matches) console.log(`→ ${m.sub.broker.name} (chat ${m.tenant.taskId})\n${m.body}\n`);
    } else if (cmd === "list") {
      const subs = await db.brokerSubscription.findMany({ include: { broker: { select: { id: true, name: true } } }, orderBy: { createdAt: "asc" } });
      if (!subs.length) console.log("no subscribers yet");
      const now = new Date();
      for (const s of subs) {
        const end = pure.endsAt(s);
        const state = pure.subState(s, now);
        const sent = await sub.leadsDelivered(s.brokerId, state === "free" ? s.startsAt : pure.addMonths(end, -1));
        console.log(`${s.broker.name} · ${state} until ${pure.dateLabel(end)} · ${s.zoneSlugs.join(", ")} · ${sent} tenant(s) this period${state === "paid" && sent < pure.GUARANTEE_LEADS ? ` (under ${pure.GUARANTEE_LEADS} at the end → pnpm sub free)` : ""} · ${s.brokerId}`);
      }
    } else throw new Error("usage: pnpm sub list | preview | add | pay | free | cancel | sends on|off|status");
  } finally {
    await db.$disconnect();
  }
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exit(1);
});
