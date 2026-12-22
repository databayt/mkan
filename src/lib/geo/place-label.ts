import type { Locale } from "@/components/internationalization/config";
import type { Country } from "@/lib/country";
import { KIGALI_ZONE_BY_SLUG, zoneLabel, zoneNamed } from "@/lib/geo/kigali-zones";
import { getPortSudanZone, matchPortSudanZoneByText } from "@/lib/geo/portsudan-zones";

/** The searched place in the visitor's language: a Kigali zone or a Port Sudan zone by name, else the text as typed. */
export function placeLabel(text: string, country: Country, lang: Locale): string {
  if (country === "RW") {
    const zone = KIGALI_ZONE_BY_SLUG.get(text.toLowerCase().trim()) ?? zoneNamed(text);
    return zoneLabel(zone?.slug, lang) ?? text;
  }
  const zone = getPortSudanZone(text) ?? matchPortSudanZoneByText(text);
  return zone ? (lang === "ar" ? zone.nameAr : zone.nameEn) : text;
}
