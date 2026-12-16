"use client"

import React from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { useGlobalStore } from '@/state/filters'
import { PropertyCard } from './card'
import { Listing } from '@/types/listing'
import Link from 'next/link'
import { useLocale } from '@/components/internationalization/use-locale'
import { useDictionary } from '@/components/internationalization/dictionary-context'
import { formatCurrency } from '@/lib/i18n/formatters'
import { cardImages, cardPrice } from '@/lib/listing-price'
import { addFavoriteProperty, removeFavoriteProperty } from '@/lib/actions/user-actions'
import { useSession } from 'next-auth/react'
import { qualifiesAsGuestFavorite } from '@/lib/guest-favorite'
import { listingSegment } from '@/lib/listing-code'
import { coverBlurOf } from '@/lib/image-variants'

interface PropertyListingsProps {
  properties: Listing[]
  favoriteIds?: number[]
  /** Heading override (the Rwanda home); defaults to the Port Sudan dictionary title. */
  title?: string
}

export const PropertyListings = ({ properties, favoriteIds = [], title }: PropertyListingsProps) => {
  const router = useRouter()
  const { locale } = useLocale()
  const dict = useDictionary()
  const { data: session } = useSession()
  const viewMode = useGlobalStore((s) => s.viewMode)
  const filters = useGlobalStore((s) => s.filters)
  const [localFavorites, setLocalFavorites] = React.useState<Set<number>>(new Set(favoriteIds))

  const handleFavoriteToggle = async (propertyId: string, isFavorite: boolean) => {
    if (!session?.user?.id) return
    const id = parseInt(propertyId)
    setLocalFavorites(prev => {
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
      // Revert on failure
      setLocalFavorites(prev => {
        const next = new Set(prev)
        isFavorite ? next.delete(id) : next.add(id)
        return next
      })
    }
  }

  const handleCardClick = (propertyId: string) => {
    router.push(`/${locale}/listings/${propertyId}`)
  }

  if (!properties || properties.length === 0) {
    return (
      <div className="w-full p-4">
        <h3 className="text-sm px-4 font-bold">
          0 <span className="text-gray-700 font-normal">{dict?.rental?.listing?.propertiesAvailable ?? "Properties Available"}</span>
        </h3>
        <div className="flex items-center justify-center py-12">
          <div className="text-center">
            <h3 className="text-lg font-semibold text-gray-900 mb-2">{dict?.rental?.listing?.noProperties ?? "No properties found"}</h3>
            <p className="text-gray-600">{dict?.rental?.listing?.adjustFilters ?? "Try adjusting your search filters to see more results."}</p>
          </div>
        </div>
      </div>
    )
  }

  // Transform properties to match PropertyCard interface
  const transformedProperties = properties.map(property => ({
    // `id` stays the row id — it is the favourites key. Navigation uses the
    // code via `linkId`.
    id: property.id.toString(),
    linkId: listingSegment(property),
    images: cardImages(property),
    coverBlur: coverBlurOf(property),
    title: property.title || "Property",
    location: `${property.location?.city || ""}, ${property.location?.state || ""}`,
    dates: undefined, // You can add availability dates logic here
    price: cardPrice(property)?.amount ?? 0,
    per: cardPrice(property)?.per ?? "night",
    currency: property.currency ?? "SDG",
    rating: property.averageRating || 4.5, // Default rating
    isSuperhostBadge: false, // You can add logic for this
    isGuestFavorite: qualifiesAsGuestFavorite(property),
    isFavorite: localFavorites.has(property.id),
    onFavoriteToggle: handleFavoriteToggle,
    onCardClick: handleCardClick,
  }))

  return (
    <div className="w-full">
      {/* <h3 className="text-sm px-4 font-bold mb-4">
        {properties.length}{' '}
        <span className="text-gray-700 font-normal">
          Properties Available
        </span>
      </h3> */}
      <Link href={`/${locale}/search`} className="text-xl font-bold mb-6 flex items-center gap-1 hover:text-gray-700 transition-colors">
        {title ? title : (dict?.home?.sections?.popular ?? 'Popular homes in Portsudan')}
        <svg className="w-3 h-3 mt-1 rtl:rotate-180" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={4} d="M9 5l7 7-7 7" />
        </svg>
      </Link>
      
      {viewMode === 'grid' ? (
        <div className="">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
            {transformedProperties.map((property) => (
              <PropertyCard key={property.id} {...property} />
            ))}
          </div>
        </div>
      ) : (
        <div className="p-4 space-y-4">
          {transformedProperties.map((property) => (
            <div key={property.id} className="border rounded-lg p-4 hover:shadow-md transition-shadow">
              <div className="flex gap-4">
                <div className="w-48 h-32 bg-gray-200 rounded-lg overflow-hidden relative">
                  {property.images[0] && (
                    <Image
                      src={property.images[0]}
                      alt={property.title}
                      width={192}
                      height={128}
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>
                <div className="flex-1">
                  <h3 className="font-semibold text-lg mb-2">{property.title}</h3>
                  <p className="text-gray-600 mb-2">{property.location}</p>
                  <p className="font-semibold text-lg">{property.price > 0 ? <>{formatCurrency(property.price, locale, property.currency)}/{property.per === "month" ? (dict?.rental?.property?.card?.month ?? 'month') : (dict?.rental?.property?.card?.night ?? 'night')}</> : "—"}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
} 