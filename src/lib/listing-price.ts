import { hasHomePhotos } from "@/lib/home-photos";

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

/** A card's pictures: the photos made from a TikTok home's video, else the video's poster, never its raw stills. */
export function cardImages(l: { photoUrls?: string[] | null; videoUrl?: string | null; videoPosterUrl?: string | null }): string[] {
  return !hasHomePhotos(l.photoUrls) && l.videoUrl && l.videoPosterUrl ? [l.videoPosterUrl] : (l.photoUrls ?? []);
}
