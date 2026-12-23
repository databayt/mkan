import { cache } from "react";
import { db } from "@/lib/db";
import { districtName } from "@/lib/geo/rwanda-places";
import { zoneLabel } from "@/lib/geo/kigali-zones";
import { LEAD_SOURCES } from "@/components/agent/search";
import { brokerAnswers } from "@/components/agent/broker";
import { loadPriceModel, priceCheck } from "@/lib/pricing/price-check";
import { canSay, roundRange } from "@/lib/pricing/price-say-pure";
import { isCheckedRecently } from "@/lib/trust/trust-pure";
import { pickSimilar } from "./similar-pure";

export type PageLang = "en" | "ar" | "rw" | "fr";

export const fetchHome = cache(async (id: number) =>
  db.listing
    .findUnique({
      where: { id },
      select: {
        id: true,
        code: true,
        sourceListingId: true,
        title: true,
        description: true,
        photoUrls: true,
        videoUrl: true,
        videoPosterUrl: true,
        propertyType: true,
        currency: true,
        rentPeriod: true,
        priceMonth: true,
        bedrooms: true,
        bathrooms: true,
        isPublished: true,
        source: true,
        lostAt: true,
        depositMonths: true,
        commissionPct: true,
        noCommission: true,
        viewingFee: true,
        waterIncluded: true,
        electricityIncluded: true,
        amenities: true,
        isParkingIncluded: true,
        isPetsAllowed: true,
        furnished: true,
        numberOfReviews: true,
        // The point stays on the server: only its rounded form reaches the map (k-pure.ts).
        location: { select: { state: true, sector: true, neighbourhood: true, latitude: true, longitude: true } },
        brokers: { where: { role: "OWNER" }, select: { id: true }, take: 1 },
      },
    })
    .catch(() => null),
);

export type Home = NonNullable<Awaited<ReturnType<typeof fetchHome>>>;

// Published or not: a broker home always lives here, never on the nightly listing page (2026-11-15).
export const isBrokerHome = (h: Home) => (LEAD_SOURCES as readonly string[]).includes(h.source ?? "") && h.rentPeriod === "MONTHLY";

/**
 * The home's price check and trust facts (docs/trust.md). Each is hidden cleanly: no saved price model, a
 * failed or slow read, or no broker yes inside 72 h shows nothing. "Checked today" is a BROKER'S answer
 * (brokerAnswers), never lastAvailabilityConfirmedAt, which imports stamp at scrape time.
 */
export async function trustFacts(h: Home) {
  const withTimeout = <T,>(p: Promise<T>) => Promise.race([p, new Promise<null>((res) => setTimeout(() => res(null), 2_500))]);
  const priced = h.rentPeriod === "MONTHLY" && h.currency === "RWF" && !!h.priceMonth;
  const [check, answers] = await Promise.all([
    priced
      ? withTimeout(
          loadPriceModel(db).then((m) => (m ? priceCheck(db, m, { listingId: h.id }) : null)),
        ).catch(() => null)
      : Promise.resolve(null),
    withTimeout(brokerAnswers([h.id])).catch(() => null),
  ]);
  const yes = answers?.get(h.id);
  const range = check && canSay(check) ? roundRange(check.low, check.high) : null;
  return {
    checkedToday: yes?.status === "AVAILABLE" && isCheckedRecently(yes.at),
    price: check && range ? { ...range, n: check.n, verdict: check.verdict, tooGood: check.tooGood } : null,
  };
}

export function placeOf(h: { location: { state: string | null; sector: string | null; neighbourhood: string | null } | null }, lang: PageLang): string | null {
  const zone = zoneLabel(h.location?.neighbourhood ?? h.location?.sector ?? null, lang);
  if (zone) return zone;
  const district = (h.location?.state ?? "").toUpperCase();
  return district ? districtName(district, lang) || h.location?.state || null : null;
}

/** Free, published broker homes near this one's size and rent (similar-pure.ts picks them). */
export async function similarHomes(home: Home, n = 6) {
  const district = home.location?.state ?? null;
  const rows = await db.listing.findMany({
    where: {
      id: { not: home.id },
      isPublished: true,
      lostAt: null,
      rentPeriod: "MONTHLY",
      currency: "RWF",
      source: { in: [...LEAD_SOURCES] },
      sourceUrl: { not: null },
      ...(home.priceMonth ? { priceMonth: { gte: Math.round(home.priceMonth * 0.6), lte: Math.round(home.priceMonth * 1.4) } } : {}),
      location: { city: { equals: "Kigali", mode: "insensitive" }, ...(district ? { state: { equals: district, mode: "insensitive" } } : {}) },
    },
    select: {
      // videoUrl too: without it pagePhotos would hand out a video home's raw stills.
      id: true, title: true, propertyType: true, rentPeriod: true, priceMonth: true, bedrooms: true, lostAt: true, photoUrls: true, videoUrl: true, videoPosterUrl: true,
      location: { select: { state: true, sector: true, neighbourhood: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: 30,
  });
  return pickSimilar(
    { id: home.id, priceMonth: home.priceMonth, bedrooms: home.bedrooms, district },
    rows.map((r) => ({ ...r, district: r.location?.state ?? null })),
    n,
  );
}

export type SimilarHome = Awaited<ReturnType<typeof similarHomes>>[number];
