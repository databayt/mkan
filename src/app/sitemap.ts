import type { MetadataRoute } from "next";
import { unstable_cache } from "next/cache";
import { db } from "@/lib/db";
import { listingSegment } from "@/lib/listing-code";
import { homePath } from "@/components/agent/home-path";
import { LEAD_SOURCES } from "@/components/agent/search";
import { catalogueCountry, type Country } from "@/lib/country";
import { requestCountry } from "@/lib/country-server";
import { sitemapEntries, type SitemapListing, type SitemapOffice } from "@/lib/sitemap-build";

// One sitemap.xml per host: the proxy matcher skips dotted paths, so the host is read here. Reading it
// makes this route dynamic, so the two database reads are cached for an hour (they used to be the
// route's own revalidate window) and keyed by country.
// Dynamic listing pages. Submit the code, not the row id. The sitemap used to hand Google
// `/listings/1180` while the CRM and every WhatsApp message handed hosts
// `/listings/0001-01` — the same room, indexed as two.
const listingRows = unstable_cache(
  async (country: Country): Promise<SitemapListing[]> => {
    try {
      const inCountry = catalogueCountry(country);
      const listings = await db.listing.findMany({
        where: { isPublished: true, draft: false, ...(inCountry ? { location: { country: inCountry } } : {}) },
        select: { id: true, code: true, sourceListingId: true, source: true, rentPeriod: true, updatedAt: true },
      });
      return listings.map((listing) => {
        // A broker's monthly home lives on /k/K<id>; its /listings address only forwards there (databayt/mkan#145).
        const lead = listing.rentPeriod === "MONTHLY" && (LEAD_SOURCES as readonly string[]).includes(listing.source ?? "");
        const path = lead ? homePath("", listing.id).replace(/^\/+/, "/") : `/listings/${encodeURIComponent(listingSegment(listing))}`;
        return { id: listing.id, code: listing.code, sourceListingId: listing.sourceListingId, updatedAt: listing.updatedAt, path, lead };
      });
    } catch {
      return []; // DB unavailable during build, return static only
    }
  },
  ["sitemap-listings"],
  { revalidate: 3600, tags: ["listings"] },
);

const officeRows = unstable_cache(
  async (): Promise<SitemapOffice[]> => {
    try {
      return await db.transportOffice.findMany({ where: { isActive: true }, select: { id: true, updatedAt: true } });
    } catch {
      return []; // DB unavailable during build
    }
  },
  ["sitemap-offices"],
  { revalidate: 3600, tags: ["listings"] },
);

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const country = await requestCountry();
  const [listings, offices] = await Promise.all([listingRows(country), country === "SD" ? officeRows() : []]);
  return sitemapEntries({ country, listings, offices });
}
