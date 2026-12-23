/**
 * The trust gate (Abdout, 2026-11-15): a home is on the site only when a tenant can actually get it —
 * someone Mkan can reach about it, a price, a place, real photos with no broker number on them (or,
 * for a TikTok home, the checked cover of its video until photos are made from it: pages never play video), and not gone. 4,687 Airbnb homes were public with nobody to ask; the 1,000 broker homes that had a
 * broker were hidden. `pnpm listings:gate` applies this both ways, so one run is the swap.
 *
 * Pure on purpose: the script loads the rows, this decides, tests pin every reason.
 */

/** RWF a month above which a "rent" is a sale price read as rent (tiktok-post-pure MAX_MONTHLY_RENT). */
export const MAX_MONTHLY_RENT = 15_000_000;
export const MIN_PHOTOS = 3;

export type GateReason = "lost" | "no-contact" | "no-price" | "for-sale" | "no-place" | "few-photos" | "photo-phone" | "scam-risk";

export interface GateContact {
  phones: string[];
  whatsapp?: string | null;
  optOut?: boolean;
  /** Merged into another broker: the survivor carries the contact. */
  mergedIntoId?: string | null;
}

export interface GateHome {
  rentPeriod: "MONTHLY" | "NIGHTLY" | string | null;
  priceMonth: number | null;
  pricePerNight: number | null;
  photoUrls: string[];
  lostAt: Date | string | null;
  claimedAt: Date | string | null;
  hostPhone: string | null;
  /** The home's brokers' directory entries; a ListingBroker with no entry passes its user's phone as one. */
  contacts: GateContact[];
  /** An area, sector, neighbourhood or a map pin. */
  hasPlace: boolean;
  /** The photos on file show a broker's number (the TikTok ledger's OCR). */
  photosShowPhone: boolean;
  /** A TikTok home shown by its video's checked cover (home-photos.ts pagePhotos): one picture is enough, and it was read. */
  hasVideo?: boolean;
  /** Scam/bait score (pricing/risk-pure.ts); at RISK_PULL_AT or more the home stays off the site. Omitted = not scored. */
  riskScore?: number | null;
}

/** = PULL_AT in src/lib/pricing/risk-pure.ts, kept literal so this file stays dependency-free. */
export const RISK_PULL_AT = 70;

const reachable = (c: GateContact) => !c.optOut && !c.mergedIntoId && (c.phones.some((p) => p.trim()) || !!c.whatsapp?.trim());

export function gateOf(h: GateHome): { ok: boolean; reasons: GateReason[] } {
  const reasons: GateReason[] = [];
  if (h.lostAt) reasons.push("lost");
  if (!h.claimedAt && !h.hostPhone?.trim() && !h.contacts.some(reachable)) reasons.push("no-contact");
  const price = h.rentPeriod === "MONTHLY" ? h.priceMonth : h.pricePerNight;
  if (!price || price <= 0) reasons.push("no-price");
  else if (h.rentPeriod === "MONTHLY" && price > MAX_MONTHLY_RENT) reasons.push("for-sale");
  if (!h.hasPlace) reasons.push("no-place");
  if ((h.riskScore ?? 0) >= RISK_PULL_AT) reasons.push("scam-risk");
  if (!h.hasVideo) {
    if (h.photoUrls.filter((u) => u?.trim()).length < MIN_PHOTOS) reasons.push("few-photos");
    if (h.photosShowPhone) reasons.push("photo-phone");
  }
  return { ok: reasons.length === 0, reasons };
}

/** What the run would flip: hide the published that fail, publish the hidden that pass. */
export function gateMove(isPublished: boolean, draft: boolean, ok: boolean): "publish" | "hide" | null {
  const shown = isPublished && !draft;
  if (ok && !shown) return "publish";
  if (!ok && isPublished) return "hide";
  return null;
}
