"use client"

import React from "react"
import { useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import { SearchCard } from "./property/search-card"
import { cardImages, cardPrice } from "@/lib/listing-price"
import { Listing } from "@/types/listing"
import { useLocale } from "@/components/internationalization/use-locale"
import { useDictionary } from "@/components/internationalization/dictionary-context"
import { formatNumber } from "@/lib/i18n/formatters"
import { addFavoriteProperty, removeFavoriteProperty } from "@/lib/actions/user-actions"
import { qualifiesAsGuestFavorite } from "@/lib/guest-favorite"
import { zonePlace } from "@/lib/geo/zone"
import { listingSegment } from "@/lib/listing-code"
import { coverBlurOf } from "@/lib/image-variants"

interface SearchResultsProps {
  properties: Listing[]
  favoriteIds?: number[]
  /** Trip length, when a date range is active — switches cards to a trip total. */
  nights?: number
  /** Pre-formatted trip-date label (e.g. "Jul 1 – 6") shown on every card. */
  datesLabel?: string
  /** The grid's class; the results page's own unless said. */
  grid?: string
}

export function SearchResults({
  properties,
  favoriteIds = [],
  nights,
  datesLabel,
  grid = "search-grid",
}: SearchResultsProps) {
  const router = useRouter()
  const { locale } = useLocale()
  const dict = useDictionary()
  const { data: session } = useSession()
  const sp = dict.rental?.searchPage as Record<string, string> | undefined
  const [favorites, setFavorites] = React.useState<Set<number>>(new Set(favoriteIds))

  const buildLocationSubtitle = (l: Listing): string | undefined => {
    if (!l.location) return undefined
    const prefix = sp?.entireHome ?? (locale === "ar" ? "شقة بالكامل في" : "Entire home in")
    const place = zonePlace(l.location, locale) || l.location.city || l.location.address
    // A room in a shared house is not an entire home.
    if (l.propertyType === "Rooms") return place || undefined
    return place ? `${prefix} ${place}` : undefined
  }

  const handleFavoriteToggle = async (propertyId: string, isFavorite: boolean) => {
    if (!session?.user?.id) return
    const id = parseInt(propertyId)
    setFavorites((prev) => {
      const next = new Set(prev)
      isFavorite ? next.add(id) : next.delete(id)
      return next
    })
    try {
      if (isFavorite) {
        await addFavoriteProperty(session.user.id, id)
      } else {
        await removeFavoriteProperty(session.user.id, id)
      }
    } catch {
      // Roll back the optimistic toggle on failure.
      setFavorites((prev) => {
        const next = new Set(prev)
        isFavorite ? next.delete(id) : next.add(id)
        return next
      })
    }
  }

  const handleCardClick = (propertyId: string) => {
    router.push(`/${locale}/listings/${propertyId}`)
  }

  // Build the gray specs line: "{n} bedroom(s) · {m} bath(s)" (Airbnb).
  const buildSpecs = (l: Listing): string => {
    const parts: string[] = []
    // A studio has none, and says so in its title.
    if (l.bedrooms) {
      const label = l.bedrooms === 1 ? (sp?.bedroom ?? "bedroom") : (sp?.bedrooms ?? "bedrooms")
      parts.push(`${formatNumber(l.bedrooms, locale)} ${label}`)
    }
    if (l.bathrooms != null) {
      const label = l.bathrooms === 1 ? (sp?.bath ?? "bath") : (sp?.baths ?? "baths")
      parts.push(`${formatNumber(l.bathrooms, locale)} ${label}`)
    }
    return parts.join(" · ")
  }

  return (
    <div className={grid}>
      {properties.map((l, index) => {
        const cp = cardPrice(l)
        const price = cp?.amount ?? 0
        const monthly = cp?.per === "month"
        // Length-of-stay discount (weekly ≥ 7 nights, monthly ≥ 28), as a percent.
        // Drives Airbnb's struck-through "was" price when a trip total applies.
        const discountPct =
          monthly ? 0 : nights && nights >= 28
            ? l.monthlyDiscount ?? 0
            : nights && nights >= 7
            ? l.weeklyDiscount ?? 0
            : 0
        const baseTotal = nights ? price * nights : price
        const discountedTotal =
          discountPct > 0 ? Math.round(baseTotal * (1 - discountPct / 100)) : baseTotal
        return (
          <SearchCard
            key={l.id}
            imageVariant="search"
            id={l.id.toString()}
            linkId={listingSegment(l)}
            images={cardImages(l)}
            coverBlur={coverBlurOf(l)}
            title={l.title ?? ""}
            subtitle={buildLocationSubtitle(l)}
            specs={buildSpecs(l)}
            dates={datesLabel}
            pricePerNight={price}
            per={cp?.per ?? "night"}
            currency={l.currency ?? "SDG"}
            totalPrice={nights && !monthly ? discountedTotal : undefined}
            originalPrice={nights && !monthly && discountPct > 0 ? baseTotal : undefined}
            nights={nights}
            rating={l.averageRating}
            reviewsCount={l.numberOfReviews ?? 0}
            isGuestFavorite={qualifiesAsGuestFavorite(l)}
            isFavorite={favorites.has(l.id)}
            onFavoriteToggle={handleFavoriteToggle}
            onCardClick={handleCardClick}
            priority={index < 4}
          />
        )
      })}
    </div>
  )
}
