"use client"

import React, { useState } from 'react'
import { Heart, Star } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { PropertyImage } from '@/components/atom/property-image'
import GuestFavoriteBadge from '@/components/listings/guest-favorite-badge'
import { useDictionary } from '@/components/internationalization/dictionary-context'
import { useLocale } from '@/components/internationalization/use-locale'
import { formatCurrency } from '@/lib/i18n/formatters'

interface PropertyCardProps {
  id: string
  images: string[]
  title: string
  location: string
  dates?: string
  price: number
  currency?: string
  rating: number
  isSuperhostBadge?: boolean
  /** "Guest favorite" pill on the image's top-start corner (Airbnb). */
  isGuestFavorite?: boolean
  isFavorite?: boolean
  onFavoriteToggle?: (id: string, isFavorite: boolean) => void
  onCardClick?: (id: string) => void
  className?: string
}

export function PropertyCard({
  id,
  images = [],
  title,
  location,
  dates,
  price,
  currency,
  rating,
  isSuperhostBadge = false,
  isGuestFavorite = false,
  isFavorite = false,
  onFavoriteToggle,
  onCardClick,
  className
}: PropertyCardProps) {
  const dict = useDictionary()
  const { locale } = useLocale()
  const t = dict?.property?.card
  const guestFavoriteLabel =
    (dict.property?.guestFavorite as Record<string, string> | undefined)?.title ?? 'Guest favorite'
  const [currentImageIndex, setCurrentImageIndex] = useState(0)
  const [isLiked, setIsLiked] = useState(isFavorite)

  const handleFavoriteClick = (e: React.MouseEvent) => {
    e.stopPropagation()
    setIsLiked(!isLiked)
    onFavoriteToggle?.(id, !isLiked)
  }

  const handleCardClick = () => {
    onCardClick?.(id)
  }

  const handleImageNavigation = (e: React.MouseEvent, index: number) => {
    e.stopPropagation()
    setCurrentImageIndex(index)
  }

  // Fallback image if no images provided
  const displayImages = images.length > 0 ? images : ['/api/placeholder/303/287']

  return (
    <div
      className={cn(
        "w-full max-w-none sm:max-w-sm cursor-pointer group",
        className
      )}
      onClick={handleCardClick}
    >
      {/* Image Container */}
      <div className="relative mb-3">
        {/* Main Image */}
        <div className="relative w-full aspect-[4/3] bg-gray-200 rounded-md overflow-hidden">
          <PropertyImage
            src={images.length > 0 ? (images[currentImageIndex] ?? images[0]) : undefined}
            alt={title}
            variant="card"
            seed={id || title}
            className="transition-transform duration-300 group-hover:scale-105"
          />

          {/* Favorite Button */}
          <Button
            variant="ghost"
            size="icon"
            className="absolute top-3 end-3.5 w-6 h-6 backdrop-blur-sm rounded-full"
            onClick={handleFavoriteClick}
            aria-label={isLiked ? (t?.removeFavorite ?? "Remove from favorites") : (t?.addFavorite ?? "Add to favorites")}
          >
            <Heart
              className={cn(
                "w-4 h-4 transition-colors",
                isLiked ? "fill-red-500 text-red-500" : "text-white"
              )}
            />
          </Button>

          {/* Guest favorite pill — owns the top-start corner over superhost */}
          {isGuestFavorite && (
            <GuestFavoriteBadge label={guestFavoriteLabel} />
          )}

          {/* Superhost Badge */}
          {!isGuestFavorite && isSuperhostBadge && (
            <Badge
              variant="secondary"
              className="absolute top-3 start-3 bg-white text-gray-800 text-xs font-medium"
            >
              {t?.superhost ?? "Superhost"}
            </Badge>
          )}

          {/* Image Navigation Dots */}
          {displayImages.length > 1 && (
            <div className="absolute bottom-3 left-1/2 transform -translate-x-1/2 flex space-x-1">
              {displayImages.map((_, index) => (
                <button
                  key={index}
                  className={cn(
                    "w-1.5 h-1.5 rounded-full transition-all duration-200",
                    index === currentImageIndex
                      ? "bg-white"
                      : "bg-white/50 hover:bg-white/70"
                  )}
                  onClick={(e) => handleImageNavigation(e, index)}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="space-y-1">
        {/* Title and Location Row */}
        <div className="flex items-center gap-2">
          <h5 className="text-gray-900 font-normal text-sm truncate">
            {title}
          </h5>
          <span className="text-gray-900 font-normal text-sm truncate">
            {t?.in ?? "in"} {location}
          </span>
        </div>

        {/* Dates */}
        {dates && (
          <div className="text-gray-500 text-xs">
            <span>{dates}</span>
          </div>
        )}

        {/* Price and Rating Row */}
        <div className="flex items-center gap-2">
          <div className="text-gray-500 text-xs">
            <span className="font-medium">{formatCurrency(price, locale, currency ?? "SDG")}</span>
            <span className="text-gray-500 text-xs"> {t?.night ?? "night"}</span>
          </div>
          {/* No reviews, no rating: never a default one. */}
          {rating > 0 && (
            <div className="flex items-center">
              <Star className="w-3 h-3 text-gray-500 fill-current" />
              <span className="ms-1 text-xs font-medium text-gray-500">
                {rating.toFixed(2)}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// Grid component for displaying multiple property cards
export function PropertyGrid({
  properties,
  className
}: {
  properties: Omit<PropertyCardProps, 'className'>[]
  className?: string
}) {
  return (
    <div className={cn(
      "grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-4 gap-4 sm:gap-6",
      className
    )}>
      {properties.map((property) => (
        <PropertyCard
          key={property.id}
          {...property}
        />
      ))}
    </div>
  )
} 