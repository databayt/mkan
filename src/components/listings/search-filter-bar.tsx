"use client"

import type { Amenity, PropertyType } from "@prisma/client"
import { SearchFilters } from "./search-filters"
import { useSearch, type FilterState } from "./search-provider"
import { useDictionary } from "@/components/internationalization/dictionary-context"
import { useLocale } from "@/components/internationalization/use-locale"
import { formatNumber } from "@/lib/i18n/formatters"
import type { Country } from "@/lib/country"

type Chip = { type: PropertyType; label: string } | { beds: number } | { amenity: Amenity }

// Only what enough homes are tagged with, counted on 2026-12-22, so a tap never empties the page.
// Rwanda (1,123 homes): type and bedrooms are known for 97%, parking is stated on 189; Wifi is on 18.
const CHIPS: Record<Country, Chip[]> = {
  RW: [
    { type: "Apartment", label: "apartments" },
    { type: "Villa", label: "villas" },
    { type: "Rooms", label: "rooms" },
    { beds: 1 },
    { beds: 2 },
    { beds: 3 },
    { beds: 4 },
    { amenity: "Parking" },
  ],
  SD: [{ amenity: "WiFi" }, { amenity: "AirConditioning" }, { amenity: "Kitchen" }, { amenity: "TV" }, { beds: 2 }, { beds: 3 }],
}

function isOn(c: Chip, f: FilterState): boolean {
  if ("type" in c) return f.propertyTypes.includes(c.type)
  if ("beds" in c) return f.beds === c.beds
  return f.amenities.includes(c.amenity)
}

const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])

/** The quick filters. Each is one of the Filters dialog's own values, so the two always agree. */
export function FilterChips({ country }: { country: Country }) {
  const { filters, applyFilters } = useSearch()
  const { locale } = useLocale()
  const dict = useDictionary()
  const sp = dict.rental?.searchPage as Record<string, string> | undefined
  const amenities = (dict.rental?.property?.amenities ?? {}) as Record<string, string>

  const labelOf = (c: Chip) =>
    "type" in c
      ? sp?.[c.label] ?? c.type
      : "beds" in c
        ? (sp?.bedroomsPlus ?? "{count}+").replace("{count}", formatNumber(c.beds, locale))
        : amenities[c.amenity] ?? c.amenity

  const tap = (c: Chip) =>
    applyFilters({
      ...filters,
      ...("type" in c
        ? { propertyTypes: flip(filters.propertyTypes, c.type) }
        : "beds" in c
          ? { beds: filters.beds === c.beds ? undefined : c.beds }
          : { amenities: flip(filters.amenities, c.amenity) }),
    })

  return CHIPS[country].map((c) => {
    const on = isOn(c, filters)
    return (
      <button key={JSON.stringify(c)} type="button" aria-pressed={on} onClick={() => tap(c)} className="search-chip" data-on={on || undefined}>
        {labelOf(c)}
      </button>
    )
  })
}

/** Under the bar from 768px: the Filters button, a line, the quick filters; scrolls sideways when they do not fit. */
export function SearchFilterBar({ country }: { country: Country }) {
  return (
    <div className="search-chips no-scrollbar">
      <SearchFilters />
      <span className="search-chips-line" aria-hidden />
      <FilterChips country={country} />
    </div>
  )
}
