import "server-only";

/**
 * The demand-led broker brief (brief-pure.ts has the rules and the words). Called by the driver after pre-verify
 * when a real brief found fewer than two broker-confirmed homes: one batched message to the brokers most likely to
 * answer who work the tenant's area. Everything downstream is the existing lane — a TenantRequest (so a broker's
 * reply becomes a lead through broker-inbox answerDemandAsk and is matched to the tenant), the outbox row
 * (BROKER_ASK) with its one-message-a-day, 08:00–20:00, weekly-rest and sends-gate rules, and MKAN_WA_OUTBOX.
 * Nothing is sent from here directly, and with the outbox off nothing is queued at all.
 */
import { db } from "@/lib/db";
import { REST_DAYS, startOfKigaliDay } from "../../../scripts/wa/outbox-pure";
import { answerStats, SILENT_LOOKBACK_DAYS } from "./broker-rank";
import { appendTaskEvents, wasIntroduced } from "./broker";
import { gateForTask } from "./broker-sends";
import { BRIEF_GAP_HOURS, BRIEF_LABEL, BRIEF_SENT_KIND, briefMessage, briefNeed, briefSlotsFrom, pickBriefBrokers, type BriefBroker, type BriefSentPayload } from "./brief-pure";
import { viewingLabel } from "./deal-pure";
import { optInDemand, openDemand } from "./demand";
import { coerceRequirements, EMPTY_REQUIREMENTS, mergeRequirements } from "./requirements";
import { sendMessages, type Outgoing } from "./whatsapp";

const BROKER_POOL = 400;
const phoneKey = (p: string) => p.replace(/\D/g, "");
const variants = (phones: string[]) => [...new Set(phones.map(phoneKey).filter(Boolean).flatMap((k) => [`+${k}`, k]))];

/** Is the outbox on? Off means a message would only become a Slack card, so the brief is not queued at all. */
const outboxOn = () => process.env.MKAN_WA_OUTBOX?.trim() === "1";

export type BriefResult = { sent: number; why?: "outbox-off" | "gate" | "already" | "no-brokers" | "no-task" };

/** Queue the brief for a task's tenant. Never throws into the chat: the caller catches. */
export async function queueDemandBrief(taskId: string, now = new Date()): Promise<BriefResult> {
  if (!outboxOn()) return { sent: 0, why: "outbox-off" };
  const task = await db.agentTask.findUnique({ where: { id: taskId }, select: { id: true, profileId: true, requirements: true, locale: true } });
  if (!task) return { sent: 0, why: "no-task" };
  const gate = await gateForTask(taskId);
  if (!gate.ok || !gate.waPhone) return { sent: 0, why: "gate" };
  // One brief per tenant search per BRIEF_GAP_HOURS, however often it is searched again.
  const recent = await db.agentEvent.count({ where: { taskId, kind: BRIEF_SENT_KIND, createdAt: { gte: new Date(now.getTime() - BRIEF_GAP_HOURS * 3_600_000) } } });
  if (recent > 0) return { sent: 0, why: "already" };

  const r = mergeRequirements(EMPTY_REQUIREMENTS, coerceRequirements(task.requirements));
  const query = { ...r, stay: "long" as const };
  const select = {
    id: true, kind: true, name: true, userId: true, phones: true, districts: true, neighbourhoods: true, zoneSlugs: true, stays: true,
    priceMin: true, priceMax: true, lastSeenAt: true, lastReplyAt: true, asks: true, answers: true, optOut: true, replyMinutes: true, contactName: true, relationship: true, preferredLanguage: true,
  } as const;
  // Everyone who answered an ask is in the running, however old their newest ad: the pool below is cut by it.
  const answered = await db.brokerRequest.findMany({
    where: { status: { in: ["AVAILABLE", "RENTED"] }, respondedAt: { gte: new Date(now.getTime() - SILENT_LOOKBACK_DAYS * 86_400_000) } },
    distinct: ["brokerUserId"],
    select: { brokerUserId: true },
  });
  const [recentlySeen, answerers] = await Promise.all([
    db.broker.findMany({ where: { optOut: false, phones: { isEmpty: false } }, orderBy: [{ lastSeenAt: { sort: "desc", nulls: "last" } }], take: BROKER_POOL, select }),
    answered.length ? db.broker.findMany({ where: { optOut: false, phones: { isEmpty: false }, userId: { in: answered.map((a) => a.brokerUserId) } }, select }) : [],
  ]);
  const pool = [...new Map([...answerers, ...recentlySeen].map((b) => [b.id, b])).values()];
  const userIds = pool.map((b) => b.userId).filter((u): u is string => !!u);
  const phones = variants(pool.flatMap((b) => b.phones));
  const [asks, outbound] = await Promise.all([
    userIds.length
      ? db.brokerRequest.findMany({
          where: { brokerUserId: { in: userIds }, createdAt: { gte: new Date(now.getTime() - SILENT_LOOKBACK_DAYS * 86_400_000) } },
          select: { brokerUserId: true, status: true, channel: true, sentAt: true, respondedAt: true, createdAt: true },
        })
      : [],
    db.outboundMessage.findMany({
      where: {
        to: { in: phones },
        kind: { in: ["BROKER_ASK", "BROKER_REQUEST"] },
        status: { in: ["QUEUED", "SENT"] },
        createdAt: { gte: new Date(now.getTime() - REST_DAYS * 86_400_000) },
      },
      select: { to: true, status: true, createdAt: true, sentAt: true, label: true },
    }),
  ]);
  const stats = answerStats(asks, now);
  const today = startOfKigaliDay(now);
  const contact = new Map<string, { last: Date; held: boolean; sent: Date[] }>();
  for (const m of outbound) {
    // The line's own thanks and acknowledgements (label auto-…) are not asks: they do not cost a broker's day.
    if (m.label?.startsWith("auto-")) continue;
    const k = phoneKey(m.to);
    const at = m.sentAt ?? m.createdAt;
    const prev = contact.get(k);
    contact.set(k, {
      last: !prev || at > prev.last ? at : prev.last,
      held: !!prev?.held || m.status === "QUEUED" || (!!m.sentAt && m.sentAt >= today),
      sent: [...(prev?.sent ?? []), ...(m.status === "SENT" && m.sentAt ? [m.sentAt] : [])],
    });
  }
  const brokers = pool.map((b): BriefBroker & { name: string } => {
    const s = (b.userId ? stats.get(b.userId) : undefined) ?? { askedLong: 0, answeredLong: 0, replyMin: undefined, lastTwoSilent: false };
    const c = contact.get(phoneKey(b.phones[0]!));
    return { ...b, askedLong: s.askedLong, answeredLong: s.answeredLong, answerMinutes: s.replyMin ?? null, lastTwoSilent: !!s.lastTwoSilent, lastContactAt: c?.last ?? null, sentAts: c?.sent ?? [], heldToday: c?.held ?? false };
  });
  // A number WhatsApp said does not exist takes no place from a broker who can be reached.
  const dead = new Set(
    (await db.outboundMessage.findMany({ where: { to: { in: phones }, status: "FAILED", error: { contains: '"exists":false' } }, distinct: ["to"], select: { to: true } })).map((m) => phoneKey(m.to)),
  );
  const picked = pickBriefBrokers(brokers.filter((b) => !dead.has(phoneKey(b.phones[0]!))), query, now);
  if (picked.length === 0) return { sent: 0, why: "no-brokers" };

  // The times Mkan's person can be at the house: the same two slots every other ask offers.
  const { offerSlots } = await import("./viewing-loop");
  // Read from when it is sent (written at night, it goes at 08:00), with time for a broker to answer first.
  const slotTimes = await offerSlots(briefSlotsFrom(now)).catch(() => [] as Date[]);
  const slots = slotTimes.map((t) => ({ en: viewingLabel(t, "en"), rw: viewingLabel(t, "rw"), fr: viewingLabel(t, "fr") }));

  // The request is what makes a broker's reply a lead for this tenant, and their number what alerts them.
  const { requestId } = await openDemand(task.id, task.profileId, query, task.locale);
  await optInDemand(task.id, gate.waPhone).catch(() => {});
  const messages: Outgoing[] = await Promise.all(
    picked.map(async (b) => ({
      kind: "BROKER_ASK" as const,
      to: b.phones[0]!,
      body: briefMessage(query, { introduce: !(await wasIntroduced(b.phones[0]!)), name: b.contactName, lang: b.preferredLanguage, slots }),
      label: `${BRIEF_LABEL}${b.name}`,
      brokerId: b.id,
      tenantRequestId: requestId,
    })),
  );
  await sendMessages(messages, `Brief → ${picked.length} brokers for ${briefNeed(query) || "a tenant"}`);
  await Promise.all([
    db.broker.updateMany({ where: { id: { in: picked.map((b) => b.id) } }, data: { lastAskedAt: now, asks: { increment: 1 } } }),
    appendTaskEvents(
      task.id,
      picked.map((b): [typeof BRIEF_SENT_KIND, "waiting_person", Record<string, unknown>] => [
        BRIEF_SENT_KIND,
        "waiting_person",
        { brief: true, briefId: requestId, brokerId: b.id, need: briefNeed(query) } satisfies BriefSentPayload,
      ]),
    ),
  ]);
  return { sent: picked.length };
}
