"use client"

import { useState } from "react"
import dynamic from "next/dynamic"
import { Map as MapIcon, List as ListIcon } from "lucide-react"
import { useSearch } from "./search-provider"
import { SearchResults } from "./search-results"
import { SearchPages } from "./search-pages"
import SearchMapLoader from "./search-map-loader"
import { PHASE1 } from "@/config/phase-flags"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import { useDictionary } from "@/components/internationalization/dictionary-context"
import { useLocale } from "@/components/internationalization/use-locale"
import { formatCurrency, formatNumber } from "@/lib/i18n/formatters"
import type { Country } from "@/lib/country"
import { cardPrice } from "@/lib/listing-price"

// mapbox-gl touches `window` at import time — load the mobile map client-side
// only, and only when the user opens it.
const SearchMapMobile = dynamic(() => import("./search-map-mobile"), { ssr: false })

export function SearchResultsArea({ country }: { country: Country }) {
  const {
    listings,
    total,
    loading,
    nights,
    datesLabel,
    onBoundsChange,
    searchAsMove,
    setSearchAsMove,
  } = useSearch()
  const dict = useDictionary()
  const { locale } = useLocale()
  const sp = dict.rental?.searchPage as Record<string, string> | undefined

  // Mobile-only map: Airbnb shows the results as a list with a floating "Map"
  // toggle; tapping it swaps to a full-screen map (with a synced card carousel)
  // and the toggle becomes "List". Desktop keeps the side-by-side sticky map.
  const isDesktop = useIsDesktop(1024)
  const [mobileView, setMobileView] = useState<"list" | "map">("list")
  const isPhone = !useIsDesktop(768)
  const showMobileMap = !isDesktop && mobileView === "map"

  const markers = listings
    .filter((l) => l.location?.latitude != null && l.location?.longitude != null)
    .map((l) => {
      const cp = cardPrice(l)
      return {
      id: l.id,
      price: cp?.amount ?? null,
      // Pre-formatted in the listing currency (per listing) so the map price pills match
      // the cards — "SDG 185" / "185 ج.س", not a hardcoded "$".
      priceLabel: cp ? formatCurrency(cp.amount, locale, l.currency ?? "SDG") : null,
      lat: l.location!.latitude,
      lng: l.location!.longitude,
      title: l.title ?? undefined,
      }
    })

  const homesLabel = total === 1 ? (sp?.home ?? "home") : (sp?.homes ?? "homes")

  return (
    <>
      {/* Phone: a map pinned under the bar; the results sheet rises over it, a tap opens the full map.
          The strip holds its height from the first paint; the map itself mounts on phones only. */}
      <div className="search-map-strip md:hidden">
        {isPhone &&
          (PHASE1.deferSearchMapMobile ? (
            // Low-bandwidth: mapbox-gl (~200 KB) loads only when the visitor asks for the map.
            <button
              type="button"
              onClick={() => setMobileView("map")}
              aria-label={sp?.map ?? "Show map"}
              className="flex h-full w-full items-center justify-center bg-muted"
            >
              <span className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-medium text-[#222222] shadow-[0_2px_8px_rgba(0,0,0,0.15)]">
                <MapIcon className="h-4 w-4" />
                {sp?.map ?? "Show map"}
              </span>
            </button>
          ) : (
            <SearchMapMobile
              variant="preview"
              listings={listings}
              nights={nights}
              datesLabel={datesLabel}
              onExpand={() => setMobileView("map")}
              expandLabel={sp?.map}
            />
          ))}
      </div>

      <div className="search-sheet">
        <div className="search-grab" aria-hidden />
        <div className="search-split">
          <div>
            <div className="search-head">
              <h1 className="search-count">
                {formatNumber(total, locale)} {homesLabel}
              </h1>
              <div className="search-note">
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  role="presentation"
                  focusable="false"
                  className="h-4 w-4 shrink-0"
                  style={{ display: "block", overflow: "visible" }}
                >
                  <defs>
                    <linearGradient id="mkanFeesTag" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#F65C86" />
                      <stop offset="55%" stopColor="#EF366C" />
                      <stop offset="100%" stopColor="#E0124E" />
                    </linearGradient>
                  </defs>
                  <path
                    fill="url(#mkanFeesTag)"
                    d="M3.5 12.6 11.4 20.5a2 2 0 0 0 2.83 0l6.27-6.27a2 2 0 0 0 .58-1.5l-.26-6.92a1.85 1.85 0 0 0-1.78-1.78l-6.92-.26a2 2 0 0 0-1.5.58L3.5 9.77a2 2 0 0 0 0 2.83Z"
                    style={{ filter: "drop-shadow(0 1px 0.5px rgba(0,0,0,0.2))" }}
                  />
                  <circle cx="16.2" cy="7.8" r="1.7" fill="#fff" />
                </svg>
                {/* A broker's home has a deposit and often a commission on top: "all fees" would not be true. */}
                {country === "RW" ? sp?.monthlyRent ?? "Prices are monthly rent" : sp?.pricesIncludeFees ?? "Prices include all fees"}
              </div>
            </div>

            {listings.length === 0 ? (
              <div className="py-12 text-center">
                <h2 className="mb-2 text-xl font-medium">{sp?.noExactMatches ?? "No exact matches"}</h2>
                <p className="text-muted-foreground">
                  {sp?.tryAdjusting ?? "Try adjusting your search — move the map, change filters, or zoom out."}
                </p>
              </div>
            ) : (
              <div style={{ opacity: loading ? 0.55 : 1, transition: "opacity 150ms ease" }}>
                <SearchResults properties={listings} nights={nights} datesLabel={datesLabel} />
              </div>
            )}
            <SearchPages />
          </div>

          {/* From 1024px the map, pinned 40px under the header. One map at a time: this one never mounts below. */}
          {isDesktop && (
            <div className="search-side">
              <SearchMapLoader
                markers={markers}
                onBoundsChange={onBoundsChange}
                searchAsMove={searchAsMove}
                onSearchAsMoveChange={setSearchAsMove}
                searchAsIMoveLabel={sp?.searchAsIMove}
              />
            </div>
          )}
        </div>
      </div>

      {/* Full map below 1024px, under the header. */}
      {showMobileMap && (
        <SearchMapMobile
          listings={listings}
          nights={nights}
          datesLabel={datesLabel}
          onBoundsChange={onBoundsChange}
          searchAsMove={searchAsMove}
          onSearchAsMoveChange={setSearchAsMove}
          searchAsIMoveLabel={sp?.searchAsIMove}
          top={isPhone ? 134 : 136}
        />
      )}

      {/* Floating Map / List toggle — mobile only, like airbnb.com. Rendered
          above the map overlay so it stays tappable in both views. */}
      {!isDesktop && listings.length > 0 && (
        <button
          type="button"
          onClick={() => setMobileView((v) => (v === "map" ? "list" : "map"))}
          aria-label={mobileView === "map" ? (sp?.list ?? "List") : (sp?.map ?? "Map")}
          className="flex items-center gap-2 font-medium text-white transition active:scale-95"
          style={{
            position: "fixed",
            // Clear of the phone's bottom bar.
            bottom: isPhone ? "calc(89px + env(safe-area-inset-bottom))" : 24,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 45,
            backgroundColor: "#222222",
            borderRadius: 24,
            padding: isPhone ? "11px 16px" : "15px 19px",
            fontSize: isPhone ? 12 : 14,
            lineHeight: isPhone ? "16px" : "18px",
            boxShadow: "0 3px 12px rgba(0,0,0,0.28), 0 1px 2px rgba(0,0,0,0.18)",
          }}
        >
          {mobileView === "map" ? (
            <>
              {sp?.list ?? "List"}
              <ListIcon className="h-4 w-4" />
            </>
          ) : (
            <>
              {sp?.map ?? "Map"}
              <MapIcon className="h-4 w-4" />
            </>
          )}
        </button>
      )}
    </>
  )
}
