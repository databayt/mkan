import type { MetadataRoute } from "next";
import { PHASE1 } from "@/config/phase-flags";
import { COUNTRIES, offeredLocales, rwLive, type Country } from "@/lib/country";
import { originFor } from "@/lib/metadata";

/**
 * The URLs one host's sitemap.xml lists (databayt/mkan#158). Pure, so a test can read it without a
 * database: the route handler feeds it the rows. www.mkan.sd lists Sudan's homes and the transport
 * pages; www.mkan.rw lists Rwanda's homes and the Rwanda-only pages. Until MKAN_RW_LIVE is on, the
 * Sudan sitemap is what it always was (every home, every page).
 */

export interface SitemapListing {
  id: number;
  code: string | null;
  sourceListingId: string | null;
  updatedAt: Date;
  /** The path under /<lang>: /listings/<code>, or /k/K<id> for a broker's monthly home. */
  path: string;
  /** A broker lead home: its page is Rwanda-only. */
  lead: boolean;
}

export interface SitemapOffice {
  id: string | number;
  updatedAt: Date;
}

const SD_STATIC = [
  "",
  "/today",
  "/listings",
  "/search",
  "/travel",
  "/travel/offices",
  "/travel/search",
  "/help",
  ...(PHASE1.showUnbuiltPrograms ? ["/co-hosts", "/refer", "/giftcards"] : []),
  "/privacy",
  "/terms",
  "/cookies",
  "/accessibility",
];

// Pages canonical on the Rwanda site: its home, its search, and the Rwanda-only /today.
const RW_STATIC = ["", "/search", "/today"];

export function sitemapEntries(opts: {
  country: Country;
  listings: SitemapListing[];
  offices: SitemapOffice[];
}): MetadataRoute.Sitemap {
  const { country } = opts;
  const origin = originFor(country);
  const locales = offeredLocales(country);
  const live = rwLive();
  const alt = (path: string) => ({
    languages: Object.fromEntries(locales.map((l) => [l, `${origin}/${l}${path}`])),
  });
  const each = (path: string, extra: Omit<MetadataRoute.Sitemap[number], "url" | "alternates">) =>
    locales.map((l) => ({ url: `${origin}/${l}${path}`, ...extra, alternates: alt(path) }));

  // Sudan, switch on: /today and broker homes are Rwanda's pages now and redirect there.
  const statics = country === "RW" ? RW_STATIC : live ? SD_STATIC.filter((p) => p !== "/today") : SD_STATIC;
  const staticEntries = statics.flatMap((path) =>
    each(path, { changeFrequency: "weekly" as const, priority: path === "" ? 1.0 : 0.8 }),
  );

  const homes = opts.listings
    .filter((l) => !(country === "SD" && live && l.lead))
    .flatMap((l) => each(l.path, { lastModified: l.updatedAt, changeFrequency: "daily" as const, priority: 0.7 }));

  // Intercity transport is Sudan's.
  const offices = COUNTRIES[country].hasTravel
    ? opts.offices.flatMap((o) =>
        each(`/travel/offices/${o.id}`, { lastModified: o.updatedAt, changeFrequency: "weekly" as const, priority: 0.6 }),
      )
    : [];

  return [...staticEntries, ...homes, ...offices];
}
