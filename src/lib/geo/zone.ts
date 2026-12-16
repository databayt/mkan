/**
 * Marketplace zones — the unit the supply/acquisition and browse decision is made in.
 *
 * Supports Port Sudan's 45 canonical zones (sub-city granularity) and national
 * metro districts (Khartoum, Omdurman, Bahri, East Nile, Kassala, etc.).
 */

import { classifyPoint, cityNameAr, cityNameEn, isCityCode } from "./sudan-places";
import { getPortSudanZoneLabel, resolvePortSudanZone } from "./portsudan-zones";
import { zoneLabel as kigaliZoneLabel } from "./kigali-zones";
import { districtName } from "./rwanda-places";

export {
  PORT_SUDAN_ZONES,
  PORT_SUDAN_ZONE_BY_SLUG,
  getPortSudanZone,
  getPortSudanZoneLabel,
  resolvePortSudanZone,
  searchPortSudanZones,
  isPortSudanCoords,
  type PortSudanZone,
  type PortSudanSector,
} from "./portsudan-zones";

/** Rows whose coordinates cannot be placed. Reported, never silently dropped. */
export const UNZONED = "UNZONED" as const;

/**
 * The zone for a coordinate and optional address/title text, or null when it cannot be placed.
 *
 * For Port Sudan listings, resolves to the specific sub-city zone slug (e.g. 'digna',
 * 'city-centre', 'airport-district', 'malaha', 'hadal', 'arous', etc.).
 */
export function zoneKeyFor(
  latitude: number | null | undefined,
  longitude: number | null | undefined,
  addressOrText?: string | null
): string | null {
  // 1. Try Port Sudan resolution first
  const psZone = resolvePortSudanZone(latitude, longitude, addressOrText);
  if (psZone) return psZone.slug;

  if (latitude == null || longitude == null) return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  // (0, 0) is placeholder / unlocated
  if (latitude === 0 && longitude === 0) return null;

  const hit = classifyPoint(latitude, longitude);
  if (hit.verdict === "OUTSIDE") return null;
  if (hit.city === "OTHER") return null;

  return hit.city;
}

/** Display name for a stored zone key in the viewer's language (Arabic or English). */
export function zoneLabel(key: string | null | undefined, locale: string): string | null {
  if (!key || key === UNZONED) return null;

  // 1. Check Port Sudan 45 zones
  const psLabel = getPortSudanZoneLabel(key, locale);
  if (psLabel) return psLabel;

  // 2. Kigali's districts (KIGALI_GASABO). The Sudan codes below answer "Sudan" for any key they don't know.
  if (key.startsWith("KIGALI_")) return districtName(key.slice("KIGALI_".length), siteLang(locale)) || null;

  // 3. Check national place codes. A key nobody knows ("portsudan") has no name: the home's city speaks for it.
  if (!isCityCode(key)) return null;
  return locale === "ar" ? cityNameAr(key) : cityNameEn(key);
}

const siteLang = (locale: string): "en" | "ar" | "rw" | "fr" =>
  locale === "ar" || locale === "rw" || locale === "fr" ? locale : "en";

interface PlacedLocation {
  city?: string | null;
  zoneKey?: string | null;
  neighbourhood?: string | null;
  sector?: string | null;
}

/**
 * "Nyarutarama, Kigali" — the most exact area a home is placed in, then its city, joined by the viewer's
 * own comma. Null when the area is unknown, so the caller can fall back to its own line.
 */
export function zonePlace(location: PlacedLocation | null | undefined, locale: string): string | null {
  if (!location) return null;
  const area =
    kigaliZoneLabel(location.neighbourhood, siteLang(locale)) ??
    kigaliZoneLabel(location.sector, siteLang(locale)) ??
    zoneLabel(location.zoneKey, locale);
  if (!area) return null;
  return location.city ? `${area}${locale === "ar" ? "، " : ", "}${location.city}` : area;
}
