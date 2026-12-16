import type { Locale } from "@/components/internationalization/config";
import type { Metadata } from "next";
import { getHomeListingsFor } from "@/lib/search-queries";
import { createMetadata } from "@/lib/metadata";
import { JsonLd, organizationJsonLd, webSiteJsonLd } from "@/components/seo/json-ld";
import { rwLive, type Country } from "@/lib/country";
import { Listing } from "@/types/listing";
import HomeContent from "./home-content";
import { getDictionary } from "@/components/internationalization/dictionaries";
import { localize, localizeNested } from "@/components/translation/localize";
import { Signal } from "@/components/analytics/signal";
import { TodayStrip } from "@/components/today/today-strip";

// The home page of one country site (databayt/mkan#158). Sudan's route (`(home)/page.tsx`) and Rwanda's
// internal route (`country-rw/page.tsx`, which the proxy rewrites www.mkan.rw/<lang> to) both render this
// with their own country. The country comes from the ROUTE, never from headers()/cookies(): both routes
// are ISR (`dynamic = "error"`) and cached by path, so they must stay free of request data.

export async function homeMetadata(lang: Locale, country: Country): Promise<Metadata> {
  const d = await getDictionary(lang);
  return createMetadata({
    title: d.home?.metadata?.title ?? "Mkan - Rentals & Housing",
    description: d.home?.metadata?.description ?? "Discover the best properties and furnished apartments for rent",
    locale: lang,
    country,
  });
}

async function getPublishedListings(lang: Locale, country: Country): Promise<Listing[]> {
  try {
    const listings = await getHomeListingsFor(country);
    if (!Array.isArray(listings)) return [];
    // Translate Arabic-stored listing copy (title/description) into the viewer's
    // locale, the same way the search and detail pages do. Runs on the raw
    // Prisma payload (before the Listing[] cast) and reads the translation cache
    // — manual/curated rows apply even with the live Google flag off, and it
    // falls back to the source text when no translation exists. Without this the
    // homepage cards rendered Arabic titles on `/en`.
    const localized = await localize(listings, ["title", "description"], lang);
    // City/state/country show on every card — localize the nested location too.
    const withLocation = await localizeNested(localized, "location", ["city", "state", "country"], lang);
    return withLocation as Listing[];
  } catch {
    return [];
  }
}

export async function HomePageBody({ lang, country }: { lang: Locale; country: Country }) {
  const [listings, d] = await Promise.all([getPublishedListings(lang, country), getDictionary(lang)]);
  // The strip is Kigali's (its homes and its chat): off the Sudan home once Rwanda has its own site.
  const kigaliStrip = country === "RW" || !rwLive();

  return (
    <>
      <Signal kind="visit" place="home" />
      <JsonLd data={organizationJsonLd(country)} />
      <JsonLd data={webSiteJsonLd(lang, country)} />
      {/* "Today on Mkan" (2026-11-15): rendered here, on the server, and handed to the client page as a node. */}
      <HomeContent listings={listings} locale={lang} country={country} strip={kigaliStrip ? <TodayStrip lang={lang} d={d} /> : null} />
    </>
  );
}
