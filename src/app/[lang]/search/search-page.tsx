import type { Locale } from "@/components/internationalization/config";
import { Metadata } from "next";
import SearchHeader from "@/components/listings/search-header"
import { SearchProvider } from "@/components/listings/search-provider"
import { SEARCH_PAGE_SIZE } from "@/components/listings/search-page-size"
import { SearchResultsArea } from "@/components/listings/search-results-area"
import HotelCreditDialog from "@/components/template/search/hotel-credit-dialog"
import { HomeBottomNav } from "@/components/site/home/home-bottom-nav"
import Footer from "@/components/site/footer"
import { PHASE1 } from "@/config/phase-flags"
import { createMetadata } from "@/lib/metadata";
import { getDictionary } from "@/components/internationalization/dictionaries";
import { searchListingsFor } from "@/lib/search-queries";
import type { Country } from "@/lib/country";
import { placeLabel } from "@/lib/geo/place-label";
import { formatNumber } from "@/lib/i18n/formatters";
import { type SearchFilters } from "@/lib/schemas/search-schema";
import { parseCoords } from "@/lib/distance";
import { Listing } from "@/types/listing"
import { SaveLastSearch } from "@/components/site/home/save-last-search"

// The search page of one country site (databayt/mkan#158). Sudan's route (`search/page.tsx`) and Rwanda's
// internal route (`country-rw/search/page.tsx`, which the proxy rewrites www.mkan.rw/<lang>/search to)
// both render this with their own country. The country comes from the ROUTE; client re-queries go through
// the server actions, which read it from the Host.
export async function searchMetadata(lang: Locale, country: Country): Promise<Metadata> {
  const d = await getDictionary(lang);
  return createMetadata({
    title: d.common?.search,
    description: d.rental?.hero?.subtitle,
    locale: lang,
    path: "/search",
    country,
  });
}

function toInt(v: string | undefined, max?: number) {
  if (!v) return undefined;
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return max !== undefined ? Math.min(n, max) : n;
}

// Resolve a trip-length + a short "Jul 1 – 6" label from the date params.
function resolveDates(
  checkIn: string | undefined,
  checkOut: string | undefined,
  lang: Locale
): { nights?: number; label?: string } {
  if (!checkIn || !checkOut) return {};
  const inD = new Date(checkIn);
  const outD = new Date(checkOut);
  if (Number.isNaN(inD.getTime()) || Number.isNaN(outD.getTime())) return {};
  const nights = Math.round((outD.getTime() - inD.getTime()) / 86_400_000);
  if (nights <= 0) return {};
  const fmt = new Intl.DateTimeFormat(lang, { month: "short", day: "numeric" });
  const sameMonth = inD.getMonth() === outD.getMonth() && inD.getFullYear() === outD.getFullYear();
  const label = sameMonth
    ? `${fmt.format(inD)} – ${new Intl.DateTimeFormat(lang, { day: "numeric" }).format(outD)}`
    : `${fmt.format(inD)} – ${fmt.format(outD)}`;
  return { nights, label };
}

async function getInitialListings(
  searchParams: {
    location?: string
    checkIn?: string
    checkOut?: string
    guests?: string
    lat?: string
    lng?: string
  } | undefined,
  lang: Locale | undefined,
  country: Country,
): Promise<{ listings: Listing[]; total: number }> {
  // "Nearby" arrives as a coordinate pair, not a place name. parseCoords
  // returns null unless BOTH halves are valid, so a truncated link degrades to
  // an ordinary unscoped search instead of a nonsense band around a latitude.
  const coords = parseCoords(searchParams?.lat, searchParams?.lng);
  const filters: SearchFilters = {
    location: searchParams?.location,
    checkIn: searchParams?.checkIn,
    checkOut: searchParams?.checkOut,
    guests: toInt(searchParams?.guests, 16),
    ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
    take: SEARCH_PAGE_SIZE,
    skip: 0,
  };
  const result = await searchListingsFor(country, filters, lang);
  return {
    listings: (result.success ? result.data : []) as Listing[],
    total: result.success ? result.total ?? result.data.length : 0,
  };
}

export async function SearchPageBody({
  lang,
  country,
  searchParams,
}: {
  lang: Locale
  country: Country
  searchParams?: Promise<{
    location?: string
    checkIn?: string
    checkOut?: string
    guests?: string
    adults?: string
    children?: string
    infants?: string
    pets?: string
    lat?: string
    lng?: string
  }>
}) {
  const resolvedSearchParams = await searchParams;
  const { listings, total } = await getInitialListings(resolvedSearchParams, lang, country);
  const { nights, label: datesLabel } = resolveDates(
    resolvedSearchParams?.checkIn,
    resolvedSearchParams?.checkOut,
    lang
  );

  const coords = parseCoords(resolvedSearchParams?.lat, resolvedSearchParams?.lng);

  // What the header's pill says: this search, or "Anywhere · Any week · Add guests".
  const sp = (await getDictionary(lang)).rental?.searchPage as Record<string, string> | undefined;
  const place = resolvedSearchParams?.location ? placeLabel(resolvedSearchParams.location, country, lang) : "";
  const guests = toInt(resolvedSearchParams?.guests, 16);
  const values = {
    location: place ? (sp?.homesIn ?? "{place}").replace("{place}", place) : undefined,
    dates: datesLabel,
    guests: guests ? (guests === 1 ? sp?.guestOne : (sp?.guestCount ?? "{count}").replace("{count}", formatNumber(guests, lang))) : undefined,
  };

  // Carried in baseFilters so the Filters dialog and "search as I move the map"
  // re-queries stay inside the Nearby radius instead of silently widening back
  // to the whole catalog on the first filter change.
  const baseFilters: Pick<
    SearchFilters,
    "location" | "checkIn" | "checkOut" | "guests" | "lat" | "lng"
  > = {
    location: resolvedSearchParams?.location,
    checkIn: resolvedSearchParams?.checkIn,
    checkOut: resolvedSearchParams?.checkOut,
    guests: toInt(resolvedSearchParams?.guests, 16),
    ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
  };

  return (
    <div className="min-h-screen bg-background">
      {/* The home page's "Continue your search" reads this back; a Nearby search (lat/lng) is never kept. */}
      <SaveLastSearch
        params={{
          location: resolvedSearchParams?.location,
          checkIn: resolvedSearchParams?.checkIn,
          checkOut: resolvedSearchParams?.checkOut,
          guests: resolvedSearchParams?.guests,
          adults: resolvedSearchParams?.adults,
          children: resolvedSearchParams?.children,
          infants: resolvedSearchParams?.infants,
          pets: resolvedSearchParams?.pets,
          lat: resolvedSearchParams?.lat,
          lng: resolvedSearchParams?.lng,
        }}
      />
      {/* Keyed on the resolved query. The provider seeds its listings from
          `initialListings` with useState, so a search started while already on
          /search (picking a zone in the "Where" panel, changing dates) pushed
          new params, re-ran the server query — and then rendered the previous
          results, because React reuses the instance and the initializer never
          runs again. Remounting on a genuine query change is what makes the
          fresh results appear; map panning doesn't touch the URL, so it can't
          trigger this. */}
      <SearchProvider
        key={JSON.stringify(baseFilters)}
        initialListings={listings}
        initialTotal={total}
        baseFilters={baseFilters}
        lang={lang}
        nights={nights}
        datesLabel={datesLabel}
      >
        <SearchHeader values={values} country={country} />

        {/* The listings column scrolls (window scroll); the map inside stays
            pinned. The footer below is full-width, like the reference. */}
        <SearchResultsArea country={country} />

        <Footer />
        <HomeBottomNav />

        {/* Airbnb-style hotel-credit promo — auto-surfaces once per browser. */}
        {PHASE1.showHotelCreditDialog && <HotelCreditDialog />}
      </SearchProvider>
    </div>
  )
}
