import type { MetadataRoute } from "next";
import { db } from "@/lib/db";
import { SITE_URL } from "@/lib/metadata";
import { listingSegment } from "@/lib/listing-code";
import { homePath } from "@/components/agent/home-path";
import { LEAD_SOURCES } from "@/components/agent/search";
import { i18n } from "@/components/internationalization/config";

// Regenerate hourly so newly published listings/offices surface without a
// redeploy (the file otherwise prerenders once at build).
export const revalidate = 3600;

// Per-URL hreflang: tells crawlers /en/..., /ar/... and /rw/... are the same page in
// three languages instead of two competing pages.
function languageAlternates(path: string) {
  return {
    languages: Object.fromEntries(
      i18n.locales.map((locale) => [locale, `${SITE_URL}/${locale}${path}`])
    ),
  };
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Static public pages (locale-prefixed). Auth, dashboards, and checkout
  // surfaces are intentionally excluded — they're noindexed/disallowed.
  const staticPages = [
    "",
    "/today",
    "/listings",
    "/search",
    "/travel",
    "/travel/offices",
    "/travel/search",
    "/help",
    "/co-hosts",
    "/refer",
    "/giftcards",
    "/privacy",
    "/terms",
    "/cookies",
    "/accessibility",
  ];

  const staticEntries: MetadataRoute.Sitemap = staticPages.flatMap((path) =>
    i18n.locales.map((locale) => ({
      url: `${SITE_URL}/${locale}${path}`,
      changeFrequency: "weekly" as const,
      priority: path === "" ? 1.0 : 0.8,
      alternates: languageAlternates(path),
    }))
  );

  // Dynamic listing pages
  let listingEntries: MetadataRoute.Sitemap = [];
  try {
    const listings = await db.listing.findMany({
      where: { isPublished: true, draft: false },
      select: { id: true, code: true, sourceListingId: true, source: true, rentPeriod: true, updatedAt: true },
    });

    // Submit the code, not the row id. The sitemap used to hand Google
    // `/listings/1180` while the CRM and every WhatsApp message handed hosts
    // `/listings/0001-01` — the same room, indexed as two.
    listingEntries = listings.flatMap((listing) => {
      // A broker's monthly home lives on /k/K<id>; its /listings address only forwards there (databayt/mkan#145).
      const lead = listing.rentPeriod === "MONTHLY" && (LEAD_SOURCES as readonly string[]).includes(listing.source ?? "");
      const path = lead ? homePath("", listing.id).replace(/^\/+/, "/") : `/listings/${encodeURIComponent(listingSegment(listing))}`;
      return i18n.locales.map((locale) => ({
        url: `${SITE_URL}/${locale}${path}`,
        lastModified: listing.updatedAt,
        changeFrequency: "daily" as const,
        priority: 0.7,
        alternates: languageAlternates(path),
      }));
    });
  } catch {
    // DB unavailable during build, return static only
  }

  // Dynamic transport office pages
  let officeEntries: MetadataRoute.Sitemap = [];
  try {
    const offices = await db.transportOffice.findMany({
      where: { isActive: true },
      select: { id: true, updatedAt: true },
    });

    officeEntries = offices.flatMap((office) =>
      i18n.locales.map((locale) => ({
        url: `${SITE_URL}/${locale}/travel/offices/${office.id}`,
        lastModified: office.updatedAt,
        changeFrequency: "weekly" as const,
        priority: 0.6,
        alternates: languageAlternates(`/travel/offices/${office.id}`),
      }))
    );
  } catch {
    // DB unavailable during build
  }

  return [...staticEntries, ...listingEntries, ...officeEntries];
}
