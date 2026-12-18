"use server";

// Thin server actions. Every export of a "use server" file is a public endpoint, so none of them takes a
// country: it is resolved here from the request's Host (never from an argument a client could forge) and
// handed to the readers in `@/lib/search-queries`, which take it explicitly and cache per country.

import { db } from "@/lib/db";
import { unstable_cache } from "next/cache";
import { type Prisma } from "@prisma/client";
import {
  SEARCH_CONFIG,
  type LocationSuggestion,
  type SearchFilters,
  type SearchResult,
} from "@/lib/schemas/search-schema";
import type { SEARCH_LISTING_SELECT } from "@/lib/listing-select";
import type { Lang } from "@/components/translation/types";
import { requestCountry } from "@/lib/country-server";
import { getDictionary } from "@/components/internationalization/dictionaries";
import { i18n, type Locale } from "@/components/internationalization/config";
import { cleanSearch } from "@/components/site/home/last-search";
import { toCard, type HomeCardData } from "@/lib/home-rows";
import { KIGALI_ZONE_BY_SLUG, zoneLabel, zoneNamed } from "@/lib/geo/kigali-zones";
import { getPortSudanZone, matchPortSudanZoneByText } from "@/lib/geo/portsudan-zones";
import type { Country } from "@/lib/country";
import type { Listing } from "@/types/listing";
import {
  getHomeListingsFor,
  locationSuggestionsFor,
  popularLocationsFor,
  searchListingsFor,
  zoneSuggestionsFor,
} from "@/lib/search-queries";

const LISTINGS_TAG = "listings";

/** Location suggestions for a typed query, for the country of the request. Cached 1 hour per country. */
export async function getLocationSuggestions(
  query: string,
  limit: number = SEARCH_CONFIG.MAX_LOCATION_RESULTS
): Promise<LocationSuggestion[]> {
  return locationSuggestionsFor(await requestCountry(), query, limit);
}

/** Popular locations (no query) for the country of the request. */
export async function getPopularLocations(
  limit: number = SEARCH_CONFIG.DEFAULT_POPULAR_LOCATIONS_COUNT
): Promise<LocationSuggestion[]> {
  return popularLocationsFor(await requestCountry(), limit);
}

/** The "Where" panel's opening zone list for the country of the request. */
export async function getZoneSuggestions(): Promise<LocationSuggestion[]> {
  return zoneSuggestionsFor(await requestCountry());
}

/** Featured homes for the country of the request. (Pages call `getHomeListingsFor` with their route's country.) */
export async function getHomeListings(limit: number = 36) {
  return getHomeListingsFor(await requestCountry(), limit);
}

/** Search listings server-side, scoped to the country of the request. */
export async function searchListings(
  filters: SearchFilters,
  lang?: Lang
): Promise<SearchResult<Prisma.ListingGetPayload<{ select: typeof SEARCH_LISTING_SELECT }>[]>> {
  return searchListingsFor(await requestCountry(), filters, lang);
}

/** The searched place in the visitor's language: a Kigali zone or a Port Sudan zone by name, else the text as typed. */
function placeLabel(text: string, country: Country, lang: Locale): string {
  if (country === "RW") {
    const zone = KIGALI_ZONE_BY_SLUG.get(text.toLowerCase().trim()) ?? zoneNamed(text);
    return zoneLabel(zone?.slug, lang) ?? text;
  }
  const zone = getPortSudanZone(text) ?? matchPortSudanZoneByText(text);
  return zone ? (lang === "ar" ? zone.nameAr : zone.nameEn) : text;
}

/** The most cards "Continue your search" shows. */
const LAST_SEARCH_CARDS = 14;

/**
 * The homes behind a visitor's last search, for the home page's "Based on your … search" row. The
 * input comes from a browser's storage, so it is a public endpoint's input like any other: it is
 * cleaned (shape, dates in order, guest ceilings) and the country is the request's, never an argument.
 * No match, or nothing valid to match, is an empty `cards`, never an error.
 */
export async function lastSearchRow(
  location: string,
  checkIn: string | undefined,
  checkOut: string | undefined,
  guests: number | undefined,
  lang: string
): Promise<{ place: string; cards: HomeCardData[] }> {
  const clean = cleanSearch({ location, checkIn, checkOut, guests });
  if (!clean) return { place: "", cards: [] };
  const locale = (i18n.locales as readonly string[]).includes(lang) ? (lang as Locale) : i18n.defaultLocale;
  const country = await requestCountry();
  const place = placeLabel(clean.location, country, locale);

  const [d, found] = await Promise.all([
    getDictionary(locale),
    searchListingsFor(
      country,
      {
        location: clean.location,
        checkIn: clean.checkIn,
        checkOut: clean.checkOut,
        guests: clean.guests,
        take: LAST_SEARCH_CARDS,
        skip: 0,
      },
      locale
    ),
  ]);
  if (!found.success) return { place, cards: [] };
  const homes = found.data.slice(0, LAST_SEARCH_CARDS) as unknown as Listing[];
  return { place, cards: homes.map((l) => toCard(l, locale, d)) };
}

/**
 * Cross-catalog min/max nightly price for the listings filter slider.
 *
 * Previously inlined in `/[lang]/listings/page.tsx` and ran on every
 * page request — a full aggregate over the published-listing set per
 * pageview. Now wrapped in `unstable_cache` with the `listings` tag so
 * mutations in listing-actions.ts invalidate it the same way they
 * invalidate the search-results cache.
 *
 * 1-hour TTL is generous because price bounds change rarely (only when
 * a host raises/lowers the cheapest or priciest listing in the catalog).
 */
/**
 * Slider ceiling when the aggregate is unavailable or the catalogue is empty.
 *
 * SDG per night. The old value was 1,000, which is below the cheapest real
 * listing — so on any aggregate failure the filter rendered a range that
 * excluded the entire catalogue rather than degrading to "show everything".
 */
const FALLBACK_MAX_PRICE = 500_000;

export const getPriceBounds = unstable_cache(
  async (): Promise<{ min: number; max: number }> => {
    try {
      const agg = await db.listing.aggregate({
        where: { isPublished: true, draft: false, pricePerNight: { not: null } },
        _min: { pricePerNight: true },
        _max: { pricePerNight: true },
      });
      return {
        min: agg._min.pricePerNight ?? 0,
        max: agg._max.pricePerNight ?? FALLBACK_MAX_PRICE,
      };
    } catch {
      // If the aggregate fails, fall back to safe defaults so the filter
      // slider still renders. The listings query has its own try/catch
      // so this can't bring the page down.
      return { min: 0, max: FALLBACK_MAX_PRICE };
    }
  },
  ["listings-price-bounds"],
  { revalidate: 3600, tags: [LISTINGS_TAG] }
);
