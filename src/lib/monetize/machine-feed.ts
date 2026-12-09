import "server-only";
/**
 * The loaders behind /api/machine/{funnel,viewings,brokers} (kun#317, machine#122): read-only. The shaping and
 * the masking live in machine-feed-pure.ts.
 */
import { db } from "@/lib/db";
import { scrubTitle } from "@/lib/redact";

import { BROKER_SILENT_H } from "./chat-funnel-pure";
import { loadLadder } from "./ladder";
import {
  kigaliDayStart,
  shapeBrokers,
  shapeFunnel,
  shapeViewings,
  SILENT_MAX_DAYS,
  type AskFact,
  type BrokersFeed,
  type FunnelFeed,
  type ViewingsFeed,
} from "./machine-feed-pure";

export async function loadFunnelFeed(now = new Date()): Promise<FunnelFeed> {
  return shapeFunnel(await loadLadder(db, now));
}

/** Today's and tomorrow's scheduled viewings (Kigali days). */
export async function loadViewingsFeed(now = new Date()): Promise<ViewingsFeed> {
  const visits = await db.listingVisit.findMany({
    where: { outcome: "Scheduled", scheduledFor: { gte: kigaliDayStart(now), lt: kigaliDayStart(now, 2) } },
    orderBy: { scheduledFor: "asc" },
    take: 100,
    select: {
      scheduledFor: true,
      listingId: true,
      contactPhone: true,
      listing: { select: { title: true, location: { select: { neighbourhood: true, sector: true } } } },
      deal: { select: { tenantPhone: true, broker: { select: { name: true, contactName: true } } } },
    },
  });
  return shapeViewings(
    visits.map((v) => ({
      at: v.scheduledFor,
      listingId: v.listingId,
      title: scrubTitle(v.listing.title),
      area: v.listing.location?.neighbourhood ?? v.listing.location?.sector ?? null,
      brokerName: v.deal?.broker?.contactName?.trim() || v.deal?.broker?.name || null,
      tenantPhone: v.deal?.tenantPhone ?? v.contactPhone,
    })),
    now,
  );
}

/** Asks that went out and were never answered, asked BROKER_SILENT_H hours ago or more. */
export async function loadBrokersFeed(now = new Date()): Promise<BrokersFeed> {
  const since = new Date(now.getTime() - SILENT_MAX_DAYS * 86_400_000);
  const until = new Date(now.getTime() - BROKER_SILENT_H * 3_600_000);
  const rows = await db.brokerRequest.findMany({
    where: { channel: { not: "joined" }, respondedAt: null, status: { in: ["PENDING", "NO_REPLY"] }, OR: [{ sentAt: { gte: since, lte: until } }, { sentAt: null, consentAt: { gte: since, lte: until } }] },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: { listingId: true, status: true, sentAt: true, consentAt: true, respondedAt: true, listing: { select: { title: true } }, broker: { select: { name: true, username: true } } },
  });
  const asks: AskFact[] = rows.map((r) => ({
    listingId: r.listingId,
    title: scrubTitle(r.listing.title),
    brokerName: r.broker.name || r.broker.username,
    askedAt: r.sentAt ?? r.consentAt,
    status: r.status,
    respondedAt: r.respondedAt,
  }));
  return shapeBrokers(asks, now, BROKER_SILENT_H);
}
