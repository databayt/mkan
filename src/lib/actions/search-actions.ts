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
