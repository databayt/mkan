import "server-only";

/**
 * A home a broker offered in words, on any reply (2026-11-29; the words are offer-capture-pure.ts). It becomes a lead
 * (broker-home.ts keepOtherHome: draft, unpublished, tied to the broker), is offered at once to every open tenant whose
 * brief it fits — as the broker's word, never Mkan's checked data (brief-pure.ts brokerOfferLine) — and the broker is
 * answered with two viewing times instead of "Thanks for letting us know".
 *
 * Best effort around the lead: a tenant who cannot be told never stops the others, or the broker's answer.
 */
import { db } from "@/lib/db";
import { appendTaskEvent } from "./broker";
import { keepOtherHome } from "./broker-home";
import { offerAckMessage, type LooseOffer } from "./offer-capture-pure";
import { brokerOfferLine } from "./brief-pure";
import { matchRequest } from "./demand";
import { viewingLabel } from "./deal-pure";
import { coerceRequirements, EMPTY_REQUIREMENTS, mergeRequirements } from "./requirements";
import { sendMessages } from "./whatsapp";

/** Open tenants one offer is tried against, at most (each is a search). */
const TENANTS_TRIED = 40;
export const OFFER_LABEL = "offer:";

export type OfferHome = { area: string | null; bedrooms: number | null; rent: number | null };
export type KeptOffer = { ok: true; listingId: number; created: boolean; tenants: number } | { ok: false; reason: "thin" | "no-broker" | "limit" };

/** A brief is real when it names an area or a budget: an empty search would "fit" every home. */
const realBrief = (r: { neighbourhood?: string | null; district?: string | null; maxPrice?: number | null }) => !!(r.neighbourhood || r.district || r.maxPrice);

/**
 * Offer a lead to every open tenant it fits, except the ones that already have it. Returns how many tenants it now
 * sits in the chat of. `skipRequestId`: a tenant already told by the caller.
 */
export async function offerToOpenTenants(listingId: number, home: OfferHome, now = new Date(), skipRequestId?: string | null): Promise<number> {
  const listing = await db.listing.findUnique({ where: { id: listingId }, select: { createdAt: true } });
  if (!listing) return 0;
  const since = new Date(listing.createdAt.getTime() - 1000);
  const open = await db.tenantRequest.findMany({
    where: { status: { in: ["OPEN", "MATCHED"] }, expiresAt: { gte: now }, ...(skipRequestId ? { id: { not: skipRequestId } } : {}) },
    orderBy: { updatedAt: "desc" },
    take: TENANTS_TRIED,
    select: { id: true, taskId: true, requirements: true, locale: true, phone: true, matchedListingIds: true },
  });
  let told = 0;
  for (const req of open) {
    try {
      const r = mergeRequirements(EMPTY_REQUIREMENTS, coerceRequirements(req.requirements));
      if (!realBrief(r) || req.matchedListingIds.includes(listingId)) continue;
      // Quiet: the tenant's one line is the broker's offer below, not the generic "new homes" alert.
      const ids = await matchRequest(req, since, { quiet: true });
      if (!ids.includes(listingId)) continue;
      told += 1;
      const label = `${OFFER_LABEL}${listingId}`;
      await appendTaskEvent(req.taskId, "broker_replied", "done", { listingId, via: "whatsapp", offered: { place: home.area, bedrooms: home.bedrooms, priceMonth: home.rent } });
      if (!req.phone || (await db.outboundMessage.count({ where: { tenantRequestId: req.id, label } })) > 0) continue;
      const lang = req.locale === "ar" || req.locale === "rw" || req.locale === "fr" ? req.locale : "en";
      await sendMessages([{ kind: "TENANT_ALERT", to: req.phone, body: brokerOfferLine(lang, { place: home.area, bedrooms: home.bedrooms, priceMonth: home.rent }), label, tenantRequestId: req.id }], "A broker offered a home that fits");
    } catch (err) {
      console.warn(`[agent] offer to tenant ${req.id}: ${(err as Error).message}`);
    }
  }
  return told;
}

/**
 * Keep what a broker offered as a lead (with the photos they sent) and offer it to the tenants it fits.
 * `skipRequestId`: the tenant of the ask it answered, who was already told.
 */
export async function captureOffer(brokerId: string, offer: Pick<LooseOffer, "area" | "bedrooms" | "rent" | "furnished" | "text">, photoUrls: string[] = [], now = new Date(), skipRequestId?: string | null): Promise<KeptOffer> {
  const kept = await keepOtherHome(brokerId, { area: offer.area, bedrooms: offer.bedrooms, rent: offer.rent, furnished: offer.furnished, note: offer.text });
  if (!kept.ok) return kept;
  if (photoUrls.length) await db.listing.updateMany({ where: { id: kept.listingId, photoUrls: { isEmpty: true } }, data: { photoUrls: photoUrls.slice(0, 12) } }).catch(() => {});
  const tenants = await offerToOpenTenants(kept.listingId, { area: offer.area, bedrooms: offer.bedrooms, rent: offer.rent }, now, skipRequestId).catch((err) => {
    console.warn(`[agent] offer to tenants: ${(err as Error).message}`);
    return 0;
  });
  return { ok: true, listingId: kept.listingId, created: kept.created, tenants };
}

/** The broker's answer to an offered home: a tenant waits (or will be shown it) and two times to come. */
export async function offerReplyText(seed: string, lang: "EN" | "FR" | "RW", o: { tenants: number; area: string | null }, now = new Date()): Promise<string> {
  const times = await import("./viewing-loop").then((m) => m.offerSlots(now)).catch(() => [] as Date[]);
  const code = lang === "RW" ? "rw" : lang === "FR" ? "fr" : "en";
  return offerAckMessage(seed, lang, { slots: times.map((t) => viewingLabel(t, code)), matched: o.tenants > 0, area: o.area });
}
