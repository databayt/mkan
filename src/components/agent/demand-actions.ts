"use server";

/**
 * Both ends of unmet demand, by one tap and no account: the tenant leaves a
 * WhatsApp number for an alert, and a broker answers "do you have one?" by
 * sending a home through `/b/d/<token>`. A sent home becomes an unpublished
 * lead (source WEB) the tenant's chat is matched against at once.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { askAvailabilityFor } from "./availability";
import { createBrokerHome } from "./broker-home";
import { keepPickTime } from "./pick-time";
import { parseWebTime } from "./pick-time-pure";
import { optInDemand } from "./demand";
import { normalisePhone } from "./demand-pure";
import { ownedBy, requireProfile } from "./profile";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export type OptInResult = { ok: true } | { ok: false; error: "phone" | "missing" };

/** "WhatsApp me when it's found": the number goes on this chat's request only. */
export async function optInForDemand(input: { taskId: string; phone: string }): Promise<OptInResult> {
  const phone = normalisePhone(String(input.phone ?? ""));
  if (!phone) return { ok: false, error: "phone" };
  const viewer = await requireProfile();
  const task = await db.agentTask.findFirst({ where: { id: String(input.taskId), ...ownedBy(viewer) }, select: { id: true } });
  if (!task || !(await optInDemand(task.id, phone))) return { ok: false, error: "missing" };
  // Touch the task so an open tab's poll picks the change up.
  await db.agentTask.update({ where: { id: task.id }, data: { updatedAt: new Date() } });
  return { ok: true };
}

/** Broker asks one web tenant may start from /find's cards in an hour. */
const ASKS_PER_HOUR = 5;

export type AskWithNumberResult =
  | { ok: true; outcome: "asked" | "checking" | "already" | "confirmed" | "none" }
  | { ok: false; error: "phone" | "missing" | "busy" };

/**
 * "Ask the broker" on /find's card, with the tenant's WhatsApp number beside it (2026-11-08). The
 * number is the consent and where the answer goes (demand.ts optInDemand → broker.ts applyAnswer);
 * then the same pick a WhatsApp digit makes runs (availability.ts askAvailabilityFor): the gate, the
 * broker — or, for the team's numbers and while sends are off, a #mkan card (`checking`).
 */
export async function askBrokerWithNumber(input: { taskId: string; listingId: number; phone: string; when?: string }): Promise<AskWithNumberResult> {
  const phone = normalisePhone(String(input.phone ?? ""));
  if (!phone) return { ok: false, error: "phone" };
  const listingId = Number(input.listingId);
  if (!Number.isInteger(listingId)) return { ok: false, error: "missing" };
  const viewer = await requireProfile();
  const task = await db.agentTask.findFirst({ where: { id: String(input.taskId), ...ownedBy(viewer) }, select: { id: true } });
  if (!task) return { ok: false, error: "missing" };
  // A browser reaches brokers only through this card: a few asks an hour per person, never a script's
  // loop (the gate was built to stop exactly that, broker-gate.ts — 2026-11-08).
  const recent = await db.agentEvent.count({ where: { kind: "availability_asked", createdAt: { gte: new Date(Date.now() - 3_600_000) }, task: ownedBy(viewer) } });
  if (recent >= ASKS_PER_HOUR) return { ok: false, error: "busy" };
  if (!(await optInDemand(task.id, phone))) return { ok: false, error: "missing" };
  const res = await askAvailabilityFor(task.id, listingId);
  // The time beside the number is optional and never holds up the ask: it is kept on the request just made,
  // whose message is worded when it goes out (pick-time.ts).
  const when = parseWebTime(input.when, new Date());
  if (when && res.ok && (res.asked || res.why === "already")) await keepPickTime(task.id, listingId, when).catch(() => 0);
  await db.agentTask.update({ where: { id: task.id }, data: { updatedAt: new Date() } });
  if (res.why === "busy") return { ok: false, error: "busy" };
  if (!res.ok) return { ok: false, error: "missing" };
  if (res.asked) return { ok: true, outcome: "asked" };
  // "handed": sends are paused or a team number — a person checks it. "unreachable" / "host": nobody for the
  // line to ask, and the card says so ("none"); "taken" refreshes the card to taken.
  return { ok: true, outcome: res.why === "handed" ? "checking" : res.why === "already" || res.why === "confirmed" ? res.why : "none" };
}

/** The ask behind a broker's link, with what the page and the submission need. */
export async function demandAskByToken(token: string) {
  if (!token || token.length > 64) return null;
  return db.outboundMessage.findFirst({
    where: { tokenHash: hash(token), kind: "BROKER_ASK" },
    select: {
      id: true,
      createdAt: true,
      broker: { select: { id: true, name: true, userId: true, phones: true, tiktokHandle: true } },
      tenantRequest: { select: { id: true, taskId: true, requirements: true, locale: true, phone: true, matchedListingIds: true, status: true, expiresAt: true } },
    },
  });
}

const OfferSchema = z.object({
  priceMonth: z.coerce.number().int().min(10_000).max(15_000_000),
  bedrooms: z.coerce.number().int().min(0).max(10),
  bathrooms: z.coerce.number().int().min(1).max(10).optional(),
  place: z.string().trim().min(2).max(80),
  furnished: z.boolean().optional(),
  note: z.string().trim().max(500).optional(),
  // The money terms that decide a Kigali deal (all optional).
  homeType: z.enum(["apartment", "house", "room", "studio"]).optional(),
  viewingFee: z.coerce.number().int().min(0).max(100_000).optional(),
  depositMonths: z.coerce.number().min(0).max(12).optional(),
  commissionPct: z.coerce.number().min(0).max(100).optional(),
  waterIncluded: z.boolean().optional(),
  electricityIncluded: z.boolean().optional(),
});

export type OfferResult = { ok: true; matched: boolean } | { ok: false; error: "invalid" | "expired" | "form" | "limit" };

/** A broker's home for a tenant's request: a lead, linked to the broker, matched now. */
export async function submitDemandHome(token: string, input: z.input<typeof OfferSchema>): Promise<OfferResult> {
  const ask = await demandAskByToken(token);
  if (!ask?.broker || !ask.tenantRequest) return { ok: false, error: "invalid" };
  if (ask.tenantRequest.expiresAt < new Date() || !["OPEN", "MATCHED"].includes(ask.tenantRequest.status)) return { ok: false, error: "expired" };
  const parsed = OfferSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "form" };
  const res = await createBrokerHome(ask, parsed.data);
  if (!res.ok) return res;
  return { ok: true, matched: res.matched };
}

