/**
 * The home page's rows of homes and its neighbourhood links, for one country.
 * Plain data in, plain data out: the client page gets only what a card draws.
 */
import { db } from "@/lib/db";
import { unstable_cache } from "next/cache";
import { SEARCH_LISTING_SELECT } from "@/lib/listing-select";
import { getHomeListingsFor, zoneSuggestionsFor } from "@/lib/search-queries";
import { localizeNested } from "@/components/translation/localize";
import { zoneLabel } from "@/lib/geo/kigali-zones";
import { cardImages, cardPrice } from "@/lib/listing-price";
import { coverBlurOf } from "@/lib/image-variants";
import { listingSegment } from "@/lib/listing-code";
import { qualifiesAsGuestFavorite } from "@/lib/guest-favorite";
import { formatCurrency, formatNumber } from "@/lib/i18n/formatters";
import type { Dictionary } from "@/components/internationalization/dictionaries";
import type { Locale } from "@/components/internationalization/config";
import type { Country } from "@/lib/country";
import type { Listing } from "@/types/listing";

/** Cards per row: two screens of seven on a desktop. */
const PER_ROW = 14;
/** A neighbourhood row needs to fill a desktop screen, or it reads as broken. */
const MIN_PER_ROW = 7;
const ZONE_ROWS = 8;

export interface HomeCardData {
  id: string;
  href: string;
  image?: string;
  blur?: string;
  title: string;
  price: string;
  rating?: string;
  isGuestFavorite: boolean;
}
export interface HomeRowData {
  key: string;
  title: string;
  href: string;
  cards: HomeCardData[];
}
export interface HomePlace {
  key: string;
  name: string;
  note: string;
  href: string;
}
export interface HomePlaceTab {
  key: string;
  label: string;
  places: HomePlace[];
}

/** The newest homes of each Kigali zone, `PER_ROW` each, in one query plus one read. */
const zoneHomes = unstable_cache(
  async (zones: string[]) => {
    if (zones.length === 0) return [];
    const ids = await db.$queryRaw<{ id: number }[]>`
      SELECT id FROM (
        SELECT li.id, row_number() OVER (PARTITION BY COALESCE(l.neighbourhood, l.sector) ORDER BY li.id DESC) AS rn
        FROM "Listing" li JOIN "Location" l ON l.id = li."locationId"
        WHERE li."isPublished" = true AND li.draft = false
          AND COALESCE(l.neighbourhood, l.sector) = ANY(${zones})
      ) ranked WHERE rn <= ${PER_ROW};
    `;
    return db.listing.findMany({
      where: { id: { in: ids.map((r) => r.id) } },
      select: SEARCH_LISTING_SELECT,
      orderBy: { id: "desc" },
    });
  },
  ["home-zone-rows"],
  { revalidate: 300, tags: ["listings"] }
);

const zoneOf = (l: { location: { neighbourhood?: string | null; sector?: string | null } | null }) =>
  l.location?.neighbourhood ?? l.location?.sector ?? null;

function toCard(l: Listing, lang: Locale, d: Dictionary): HomeCardData {
  const card = d.rental?.property?.card as Record<string, string> | undefined;
  const types = d.rental?.property?.types as Record<string, string> | undefined;
  const single = d.agent?.card?.types as Record<string, string> | undefined;
  // "Rooms" is the enum's plural; one card is one room.
  const type =
    l.propertyType === "Rooms" ? single?.room ?? "Room" : (l.propertyType && types?.[l.propertyType]) || (single?.house ?? "House");
  const place = zoneLabel(zoneOf(l), lang) ?? l.location?.city;
  const price = cardPrice(l);
  const amount = price ? formatCurrency(price.amount, lang, l.currency ?? "SDG") : null;
  const reviewed = (l.numberOfReviews ?? 0) > 0 && l.averageRating;
  return {
    id: String(l.id),
    href: `/${lang}/listings/${listingSegment(l)}`,
    image: cardImages(l)[0],
    blur: coverBlurOf(l),
    title: place ? `${type} ${card?.in ?? "in"} ${place}` : type,
    price: !amount
      ? "—"
      : price?.per === "month"
        ? `${amount} ${d.agent?.card?.perMonth ?? "/ month"}`
        : `${amount} ${card?.night ?? "night"}`,
    rating: reviewed
      ? formatNumber(l.averageRating as number, lang, { minimumFractionDigits: 1, maximumFractionDigits: 2 })
      : undefined,
    isGuestFavorite: qualifiesAsGuestFavorite(l),
  };
}

export async function homeRows(lang: Locale, country: Country, d: Dictionary): Promise<{ rows: HomeRowData[]; tabs: HomePlaceTab[] }> {
  const s = d.home?.sections;
  const p = d.home?.places;
  const [latestRaw, zones] = await Promise.all([getHomeListingsFor(country), zoneSuggestionsFor(country)]);
  const latest = (await localizeNested(latestRaw, "location", ["city", "state", "country"], lang)) as Listing[];
  const card = (l: Listing) => toCard(l, lang, d);

  if (country !== "RW") {
    // Sudan holds a handful of homes: one honest row beats the same five shown three times.
    const rows: HomeRowData[] = [];
    if (latest.length > 0)
      rows.push({
        key: "popular",
        title: s?.popular ?? "Popular homes in Portsudan",
        href: `/${lang}/listings`,
        cards: latest.slice(0, PER_ROW).map(card),
      });
    return { rows, tabs: [] };
  }

  // A sector's count includes its neighbourhoods; a row holds the homes filed under that exact name.
  const candidates = zones.flatMap((z) => (z.zoneSlug ? [z.zoneSlug] : [])).slice(0, ZONE_ROWS * 2);
  const homes = (await zoneHomes(candidates).catch(() => [])) as unknown as Listing[];
  const rows: HomeRowData[] = [];
  if (latest.length > 0)
    rows.push({
      key: "recent",
      title: s?.popularKigali ?? "Popular homes in Kigali",
      href: `/${lang}/listings`,
      cards: latest.slice(0, PER_ROW).map(card),
    });
  for (const slug of candidates) {
    if (rows.length > ZONE_ROWS) break;
    const own = homes.filter((h) => zoneOf(h) === slug);
    if (own.length < MIN_PER_ROW) continue;
    rows.push({
      key: slug,
      title: (p?.homesIn ?? "Homes in {place}").replace("{place}", zoneLabel(slug, lang) ?? slug),
      href: `/${lang}/listings?location=${encodeURIComponent(slug)}`,
      cards: own.map(card),
    });
  }

  const places = zones.flatMap((z) =>
    z.zoneSlug
      ? [
          {
            key: z.zoneSlug,
            name: zoneLabel(z.zoneSlug, lang) ?? z.zoneSlug,
            note: (p?.count ?? "{n} homes").replace("{n}", formatNumber(z.listingCount, lang)),
            href: `/${lang}/listings?location=${encodeURIComponent(z.zoneSlug)}`,
          },
        ]
      : []
  );
  const tabs: HomePlaceTab[] = [{ key: "popular", label: p?.popular ?? "Popular", places }];
  for (const district of ["gasabo", "kicukiro", "nyarugenge"])
    tabs.push({
      key: district,
      label: zoneLabel(district, lang) ?? district,
      places: places.filter((x) => x.key.startsWith(`${district}/`)),
    });
  return { rows, tabs: tabs.filter((t) => t.places.length > 0) };
}
