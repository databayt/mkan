import "server-only";

/**
 * The broker lead subscription, wired up: who subscribes, which tenants each one gets, payments with
 * their receipts, and renewal reminders. The rules are in src/lib/monetize/subscription-pure.ts.
 *
 * Nothing reaches a broker unless BOTH switches are on: broker sends (`pnpm wa:brokers gated`) and the
 * subscription's own (`pnpm sub sends on`, WaState `subscription-sends`, off by default). While the
 * second is off the hourly sweep reads that one row and stops, so it is safe before the tables exist.
 * Messages go through the outbox, under its hours, caps, one-a-day rule and STOP list.
 */
import { createHash } from "node:crypto";

import { Prisma, type BrokerSubscription } from "@prisma/client";

import { db } from "@/lib/db";
import type { Requirements } from "./requirements";
import {
  LEAD_FRESH_HOURS,
  ZONE_CAP,
  addMonths,
  endsAt,
  extendedUntil,
  fullZones,
  isActive,
  leadFits,
  leadMessage,
  monthsFor,
  receiptMessage,
  receiptNumber,
  reminderDue,
  renewalMessage,
  subState,
  tenantConsented,
} from "@/lib/monetize/subscription-pure";
import { inSendWindow, repNumber, startOfKigaliDay } from "../../../scripts/wa/outbox-pure";
import { TENANT_REACH, tenantNumber } from "./broker-gate";
import { brokerSendMode, testPhones } from "./broker-sends";
import { coerceRequirements, EMPTY_REQUIREMENTS, mergeRequirements } from "./requirements";
import { sendMessages } from "./whatsapp";

export const SUB_SENDS_KEY = "subscription-sends";
export const LEAD_LABEL = "sub-lead";
export const REMINDER_LABEL = "sub-renewal";
/** `auto-`: the line answering something the broker did (paid), so the one-a-day rule does not hold it. */
export const RECEIPT_LABEL = "auto-sub-receipt";

const BROKER = { select: { id: true, name: true, phones: true, optOut: true, preferredLanguage: true, priceMin: true, stays: true } } as const;

export async function subscriptionSendsOn(): Promise<boolean> {
  const row = await db.waState.findUnique({ where: { key: SUB_SENDS_KEY }, select: { value: true } }).catch(() => null);
  return (row?.value as { on?: unknown } | null)?.on === true;
}

export async function setSubscriptionSends(on: boolean): Promise<void> {
  const value = { on, at: new Date().toISOString() };
  await db.waState.upsert({ where: { key: SUB_SENDS_KEY }, create: { key: SUB_SENDS_KEY, value }, update: { value } });
}

const canSend = async () => (await subscriptionSendsOn()) && (await brokerSendMode()) === "gated";

export interface SubscriberBroker {
  id: string;
  name: string;
  phones: string[];
  optOut: boolean;
  preferredLanguage: string | null;
  priceMin: number | null;
  stays: string[];
}

/** A broker by id or by phone. */
export async function findBroker(key: string): Promise<SubscriberBroker> {
  const digits = key.replace(/\D/g, "");
  const found = await db.broker.findMany({
    where: { OR: [{ id: key }, ...(digits.length >= 9 ? [{ phones: { hasSome: [`+${digits}`, digits] } }] : [])] },
    ...BROKER,
    take: 2,
  });
  if (found.length !== 1) throw new Error(found.length ? "two brokers have that number — use the broker id" : "no such broker");
  return found[0]!;
}

/** Start (the first month free) or change the zones of a subscription. A returning broker gets no second free month. */
export async function subscribe(brokerId: string, zoneSlugs: string[], now = new Date()): Promise<BrokerSubscription> {
  if (!zoneSlugs.length) throw new Error("at least one zone is required");
  const others = await db.brokerSubscription.findMany({ where: { brokerId: { not: brokerId }, cancelledAt: null } });
  const full = fullZones(zoneSlugs, others, now);
  if (full.length) throw new Error(`already ${ZONE_CAP} subscribers in: ${full.join(", ")}`);
  return db.brokerSubscription.upsert({
    where: { brokerId },
    create: { brokerId, zoneSlugs, startsAt: now, freeUntil: addMonths(now, 1) },
    update: { zoneSlugs, cancelledAt: null },
  });
}

export async function cancelSubscription(brokerId: string, now = new Date()): Promise<BrokerSubscription> {
  return db.brokerSubscription.update({ where: { brokerId }, data: { cancelledAt: now } });
}

/** Add months without money: the guarantee (too few tenants in a paid month). */
export async function giveMonths(brokerId: string, months: number, now = new Date()): Promise<BrokerSubscription> {
  const sub = await db.brokerSubscription.findUniqueOrThrow({ where: { brokerId } });
  return db.brokerSubscription.update({ where: { brokerId }, data: { paidUntil: extendedUntil(sub, months, now) } });
}

/**
 * Money received: one SUBSCRIPTION entry on /monetize, the period moved on, and the receipt. The MoMo
 * reference makes it once — the same reference again is refused.
 */
export interface PaymentResult {
  number: string;
  until: Date;
  receipt: string;
  phone: string | null;
  queued: boolean;
}

export async function recordPayment(input: { brokerId: string; amountRwf: number; ref: string; now?: Date }): Promise<PaymentResult> {
  const now = input.now ?? new Date();
  const ref = input.ref.trim();
  if (!ref) throw new Error("the MoMo reference is required");
  const months = monthsFor(input.amountRwf);
  if (!months) throw new Error("the price is 20,000 a month or 50,000 for 3 months");
  const sub = await db.brokerSubscription.findUnique({ where: { brokerId: input.brokerId }, include: { broker: BROKER } });
  if (!sub) throw new Error("not a subscriber — add them first");
  const note = `momo:${ref}`;
  if (await db.revenueEntry.findFirst({ where: { line: "SUBSCRIPTION", note }, select: { id: true } })) throw new Error(`payment ${ref} is already recorded`);

  const until = extendedUntil(sub, months, now);
  const [entry] = await db.$transaction([
    db.revenueEntry.create({ data: { line: "SUBSCRIPTION", amountRwf: input.amountRwf, receivedAt: now, brokerId: sub.brokerId, customer: sub.broker.name, note } }),
    // Paying again after a cancel is subscribing again.
    db.brokerSubscription.update({ where: { id: sub.id }, data: { paidUntil: until, cancelledAt: null } }),
  ]);

  const number = receiptNumber(entry.id, now);
  const receipt = receiptMessage({ number, amountRwf: input.amountRwf, receivedAt: now, until, zoneSlugs: sub.zoneSlugs, ref }, sub.broker.preferredLanguage);
  const phone = sub.broker.phones[0] ?? null;
  const queued = !!phone && !sub.broker.optOut && (await canSend());
  if (queued) await sendMessages([{ kind: "BROKER_REQUEST", to: phone, body: receipt, label: RECEIPT_LABEL, brokerId: sub.brokerId }], `Subscription receipt ${number}`);
  return { number, until, receipt, phone, queued };
}

/** Tenants of the last days who said yes to a broker, can be reached and are not the team testing. */
async function freshTenants(now: Date) {
  const [tests, tasks] = await Promise.all([
    testPhones(),
    db.agentTask.findMany({
      where: { createdAt: { gte: new Date(now.getTime() - LEAD_FRESH_HOURS * 3_600_000) } },
      orderBy: { createdAt: "desc" },
      take: 300,
      select: { id: true, requirements: true, createdAt: true, brokerRequests: { select: { consentAt: true } }, ...TENANT_REACH },
    }),
  ]);
  const rep = repNumber();
  return tasks.flatMap((t) => {
    const digits = tenantNumber(t)?.replace(/\D/g, "");
    if (!digits || digits === rep || tests.has(digits) || !t.requirements || !tenantConsented(t.brokerRequests)) return [];
    return [{
      taskId: t.id,
      createdAt: t.createdAt,
      tenantKey: createHash("sha256").update(digits).digest("hex").slice(0, 32),
      requirements: mergeRequirements(EMPTY_REQUIREMENTS, coerceRequirements(t.requirements)),
    }];
  });
}

export interface LeadMatch {
  sub: BrokerSubscription & { broker: SubscriberBroker };
  tenant: { taskId: string; tenantKey: string; createdAt: Date; requirements: Requirements };
  body: string;
}

/**
 * The next tenant for each active subscriber: matched to their zones, not sent to them before, at most
 * one a day (the outbox sends a broker one message a day; a second would only go stale).
 */
export async function matchLeads(now = new Date()): Promise<LeadMatch[]> {
  const subs = (await db.brokerSubscription.findMany({ where: { cancelledAt: null }, include: { broker: BROKER, leads: { select: { tenantKey: true, createdAt: true } } } }))
    .filter((s) => isActive(s, now) && !s.broker.optOut && s.broker.phones.length > 0);
  if (!subs.length) return [];
  const tenants = await freshTenants(now);
  const today = startOfKigaliDay(now);
  return subs.flatMap((s) => {
    if (s.leads.some((l) => l.createdAt >= today)) return [];
    const had = new Set(s.leads.map((l) => l.tenantKey));
    const fit = { zoneSlugs: s.zoneSlugs, priceMin: s.broker.priceMin, stays: s.broker.stays };
    const next = tenants.find((t) => !had.has(t.tenantKey) && leadFits(fit, t.requirements));
    return next ? [{ sub: s, tenant: next, body: leadMessage(next.requirements, s.broker.preferredLanguage) }] : [];
  });
}

/** Tenants that really went out to this broker since a date (a queued row the outbox dropped does not count). */
export async function leadsDelivered(brokerId: string, since: Date): Promise<number> {
  return db.outboundMessage.count({ where: { brokerId, label: LEAD_LABEL, status: "SENT", sentAt: { gte: since } } });
}

async function sendLeads(now: Date): Promise<number> {
  let sent = 0;
  for (const { sub, tenant, body } of await matchLeads(now)) {
    // The row first: its unique key stops two runs sending one tenant twice.
    try {
      await db.subscriptionLead.create({ data: { subscriptionId: sub.id, taskId: tenant.taskId, tenantKey: tenant.tenantKey, createdAt: now } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      throw err;
    }
    await sendMessages([{ kind: "BROKER_REQUEST", to: sub.broker.phones[0]!, body, label: LEAD_LABEL, brokerId: sub.brokerId }], `Subscriber lead → ${sub.broker.name}`);
    sent += 1;
  }
  return sent;
}

async function sendReminders(now: Date): Promise<number> {
  const subs = await db.brokerSubscription.findMany({ where: { cancelledAt: null }, include: { broker: BROKER } });
  const momo = process.env.MKAN_PAYOUT_MOMO?.trim();
  const name = process.env.MKAN_PAYOUT_NAME?.trim();
  const payTo = momo ? `MoMo ${momo}${name ? ` (${name})` : ""}` : null;
  let sent = 0;
  for (const s of subs) {
    if (!reminderDue(s, now) || s.broker.optOut || !s.broker.phones[0]) continue;
    const until = endsAt(s);
    const free = subState(s, now) === "free";
    const leads = await leadsDelivered(s.brokerId, free ? s.startsAt : addMonths(until, -1));
    const body = renewalMessage({ until, free, leads, payTo }, s.broker.preferredLanguage);
    await db.brokerSubscription.update({ where: { id: s.id }, data: { remindedFor: until } });
    await sendMessages([{ kind: "BROKER_REQUEST", to: s.broker.phones[0], body, label: REMINDER_LABEL, brokerId: s.brokerId }], `Subscription renewal → ${s.broker.name}`);
    sent += 1;
  }
  return sent;
}

/** Hourly (the broker-requests cron). Reminders go first: they take the broker's one message of the day. */
export async function subscriptionSweep(now = new Date()): Promise<{ leads: number; reminders: number }> {
  if (!inSendWindow(now) || !(await canSend())) return { leads: 0, reminders: 0 };
  const reminders = await sendReminders(now);
  const leads = await sendLeads(now);
  return { leads, reminders };
}
