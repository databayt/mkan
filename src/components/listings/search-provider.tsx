"use client"

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import type { PropertyType, Amenity } from "@prisma/client"
import type { Locale } from "@/components/internationalization/config"
import { SEARCH_PAGE_SIZE } from "./search-page-size"
import { searchListings } from "@/lib/actions/search-actions"
import type { SearchFilters } from "@/lib/schemas/search-schema"
import type { Listing } from "@/types/listing"

export interface MapBounds {
  minLat: number
  maxLat: number
  minLng: number
  maxLng: number
}

// The user-tunable subset of filters that the Filters dialog edits. The
// URL-derived params (location/dates/guests) live in `baseFilters` and are
// applied underneath these on every query.
export interface FilterState {
  priceMin?: number
  priceMax?: number
  beds?: number
  baths?: number
  /** Multi-select structures — drives both "Type of place" and "Property type". */
  propertyTypes: PropertyType[]
  amenities: Amenity[]
  instantBook?: boolean
  petsAllowed?: boolean
  selfCheckIn?: boolean
}

export const EMPTY_FILTERS: FilterState = { propertyTypes: [], amenities: [] }

interface SearchContextValue {
  listings: Listing[]
  total: number
  loading: boolean
  filters: FilterState
  filterCount: number
  searchAsMove: boolean
  setSearchAsMove: (v: boolean) => void
  applyFilters: (f: FilterState) => void
  clearFilters: () => void
  /** Zero-based page of results, SEARCH_PAGE_SIZE homes each. */
  page: number
  goToPage: (page: number) => void
  onBoundsChange: (b: MapBounds) => void
  /** Current map viewport (read from a ref) — used by the Filters preview count. */
  getBounds: () => MapBounds | null
  /** URL-derived base filters (location/dates/guests) shared with the dialog preview. */
  baseFilters: Pick<
    SearchFilters,
    "location" | "checkIn" | "checkOut" | "guests" | "lat" | "lng"
  >
  lang: Locale
  nights?: number
  datesLabel?: string
}

const SearchContext = createContext<SearchContextValue | null>(null)

export function useSearch(): SearchContextValue {
  const ctx = useContext(SearchContext)
  if (!ctx) throw new Error("useSearch must be used within <SearchProvider>")
  return ctx
}

// Same context, but tolerant of being mounted outside a provider (e.g. a
// component reused on pages that don't wrap their results in one). Returns
// null so callers can fall back to props instead of throwing.
export function useSearchSafe(): SearchContextValue | null {
  return useContext(SearchContext)
}

// Count of active (non-empty) filter facets — drives the badge on the pill.
function countFilters(f: FilterState): number {
  let n = 0
  if (f.priceMin !== undefined || f.priceMax !== undefined) n++
  if (f.beds !== undefined) n++
  if (f.baths !== undefined) n++
  if (f.propertyTypes.length) n++
  n += f.amenities.length
  if (f.instantBook) n++
  if (f.petsAllowed) n++
  if (f.selfCheckIn) n++
  return n
}

export function SearchProvider({
  initialListings,
  initialTotal,
  baseFilters,
  lang,
  nights,
  datesLabel,
  children,
}: {
  initialListings: Listing[]
  initialTotal: number
  /** URL-derived filters (location/checkIn/checkOut/guests) applied beneath the dialog filters. */
  baseFilters: Pick<
    SearchFilters,
    "location" | "checkIn" | "checkOut" | "guests" | "lat" | "lng"
  >
  lang: Locale
  nights?: number
  datesLabel?: string
  children: React.ReactNode
}) {
  const [listings, setListings] = useState<Listing[]>(initialListings)
  const [total, setTotal] = useState(initialTotal)
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS)
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(0)
  const [searchAsMove, setSearchAsMove] = useState(true)

  // The global `body { overflow-x: hidden }` turns the body into a scroll
  // container, which breaks the sticky map (it would scroll away instead of
  // pinning). Inject a later, more-specific stylesheet rule scoped to the
  // search page that switches it to `clip` — same horizontal-overflow
  // clipping, but no scroll container, so `position: sticky` works. A <style>
  // rule (not an inline style) survives the consent banner's scroll lock,
  // which toggles `body.style.overflow` directly.
  useEffect(() => {
    const style = document.createElement("style")
    style.setAttribute("data-search-overflow-fix", "")
    style.textContent = "body{overflow-x:clip}"
    document.head.appendChild(style)
    return () => {
      style.remove()
    }
  }, [])

  // Refs keep `run` referentially stable so the map can capture
  // onBoundsChange once without re-binding its moveend listener.
  const boundsRef = useRef<MapBounds | null>(null)
  const filtersRef = useRef(filters)
  filtersRef.current = filters
  const searchAsMoveRef = useRef(searchAsMove)
  searchAsMoveRef.current = searchAsMove
  // Monotonic request id — a slow earlier response can't clobber a newer one.
  const reqIdRef = useRef(0)

  const run = useCallback(
    async (next: FilterState, bounds: MapBounds | null, toPage = 0) => {
      const id = ++reqIdRef.current
      setLoading(true)
      // When the map drives the query, drop the spatial intent the user
      // arrived with — the named location AND any Nearby centre — because the
      // viewport now expresses where they're looking. Keeping the radius while
      // they pan away from their own position would return nothing and read as
      // a broken map. Dates/guests survive either way.
      const { location, lat, lng, ...datesGuests } = baseFilters
      const query: SearchFilters = {
        ...(bounds ? datesGuests : baseFilters),
        priceMin: next.priceMin,
        priceMax: next.priceMax,
        beds: next.beds,
        baths: next.baths,
        propertyTypes: next.propertyTypes.length ? next.propertyTypes : undefined,
        amenities: next.amenities.length ? next.amenities : undefined,
        instantBook: next.instantBook || undefined,
        petsAllowed: next.petsAllowed || undefined,
        selfCheckIn: next.selfCheckIn || undefined,
        ...(bounds ?? {}),
        take: SEARCH_PAGE_SIZE,
        skip: toPage * SEARCH_PAGE_SIZE,
      }
      const res = await searchListings(query)
      if (id !== reqIdRef.current) return // superseded
      if (res.success) {
        setListings(res.data as Listing[])
        setTotal(res.total ?? res.data.length)
        setPage(toPage)
      }
      setLoading(false)
    },
    [baseFilters]
  )

  const applyFilters = useCallback(
    (f: FilterState) => {
      setFilters(f)
      void run(f, boundsRef.current)
    },
    [run]
  )

  const clearFilters = useCallback(() => {
    setFilters(EMPTY_FILTERS)
    void run(EMPTY_FILTERS, boundsRef.current)
  }, [run])

  const goToPage = useCallback(
    (p: number) => {
      void run(filtersRef.current, boundsRef.current, p).then(() => window.scrollTo({ top: 0, behavior: "instant" }))
    },
    [run]
  )

  const onBoundsChange = useCallback(
    (b: MapBounds) => {
      if (!searchAsMoveRef.current) return
      boundsRef.current = b
      void run(filtersRef.current, b)
    },
    [run]
  )

  const getBounds = useCallback(() => boundsRef.current, [])

  const value = useMemo<SearchContextValue>(
    () => ({
      listings,
      total,
      loading,
      filters,
      filterCount: countFilters(filters),
      searchAsMove,
      setSearchAsMove,
      applyFilters,
      clearFilters,
      page,
      goToPage,
      onBoundsChange,
      getBounds,
      baseFilters,
      lang,
      nights,
      datesLabel,
    }),
    [
      listings,
      total,
      loading,
      filters,
      searchAsMove,
      applyFilters,
      clearFilters,
      page,
      goToPage,
      onBoundsChange,
      getBounds,
      baseFilters,
      lang,
      nights,
      datesLabel,
    ]
  )

  return <SearchContext.Provider value={value}>{children}</SearchContext.Provider>
}
