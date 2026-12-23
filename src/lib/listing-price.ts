import { pagePhotos } from "@/lib/home-photos";

// The one rule for the price a public card / map pin shows.
// NIGHTLY homes show pricePerNight; MONTHLY (broker) homes show priceMonth.
// Never a "0" — a missing price returns null and the surface shows a dash.

export type PricePer = "night" | "month";

export interface CardPrice {
  amount: number;
  per: PricePer;
}

export function cardPrice(l: {
  rentPeriod?: string | null;
  pricePerNight?: number | null;
  priceMonth?: number | null;
}): CardPrice | null {
  if (l.rentPeriod === "MONTHLY") {
    return l.priceMonth != null && l.priceMonth > 0
      ? { amount: l.priceMonth, per: "month" }
      : null;
  }
  return l.pricePerNight != null && l.pricePerNight > 0
    ? { amount: l.pricePerNight, per: "night" }
    : null;
}

/** A card's pictures are its page's (pagePhotos): never a video, never the raw stills of one. */
export function cardImages(l: { photoUrls?: string[] | null; videoUrl?: string | null; videoPosterUrl?: string | null }): string[] {
  return pagePhotos(l);
}
