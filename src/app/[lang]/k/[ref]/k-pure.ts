/**
 * The /k page's small decisions, kept pure so they can be tested: what reaches the map, what "this place
 * offers", which pictures stand for a bedroom.
 */
import { roomOf } from "@/lib/home-photos";

/** About 550 m at Kigali's latitude: the area, never the door. */
const GRID = 0.005;

/** A home's point rounded to the grid before it leaves the server. Null when there is none. */
export function approxPoint(at: { latitude: number | null; longitude: number | null } | null | undefined): { latitude: number; longitude: number } | null {
  const { latitude, longitude } = at ?? {};
  if (typeof latitude !== "number" || typeof longitude !== "number" || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude === 0 && longitude === 0) return null;
  const snap = (n: number) => Number((Math.round(n / GRID) * GRID).toFixed(3));
  return { latitude: snap(latitude), longitude: snap(longitude) };
}

/**
 * The amenity keys a home really has. The two flags count only when true: false is the column's default,
 * not an answer. "Furnished" / "Unfurnished" only when the ad stated it.
 */
export function amenityKeys(h: { amenities?: readonly string[] | null; isParkingIncluded?: boolean | null; isPetsAllowed?: boolean | null; furnished?: boolean | null }): string[] {
  const keys = new Set(h.amenities ?? []);
  if (h.isParkingIncluded) keys.add("Parking");
  if (h.isPetsAllowed) keys.add("PetsAllowed");
  if (h.furnished != null) keys.add(h.furnished ? "Furnished" : "Unfurnished");
  return [...keys];
}

/** The bedroom pictures, no more of them than the home has bedrooms. */
export function bedroomPhotos(urls: readonly string[], bedrooms: number | null | undefined): string[] {
  return urls.filter((u) => roomOf(u) === "bedroom").slice(0, Math.max(1, bedrooms ?? 1));
}

/** Words that send a tenant to the broker instead of to Mkan, or name an agency. */
const OFF_PAGE = /\b(contacts?|call|dm|inbox|whatsapp|instagram|tiktok|facebook|follow|brokers?|agents?|agency|realt(y|or|ors)|real estate|ltd|commission|phone|komisiyo|umukomisiyoneri)\b/i;

/** A home's own text without the sentences that lead to its broker. Null when too little is left to read. */
export function aboutText(text: string | null | undefined): string | null {
  const kept = (text ?? "")
    // Some sources send their page's markup along: its blocks become lines, the rest goes.
    .replace(/<\/?(p|li|br|div|h\d)\b[^>]*>/gi, "\n")
    .replace(/<[a-z/!][^>]*>/gi, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .split("\n")
    .map((line) => line.split(/(?<=[.!?])\s+/).filter((s) => !OFF_PAGE.test(s)).join(" ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return kept.length >= 40 ? kept : null;
}
