import "server-only";

/**
 * Where a home really is (databayt/mkan#150). A broker's word (a WhatsApp location, a map link, a landmark) is kept once per
 * home in WaState `home-spot:<listingId>`, so no broker is asked twice; a listing's own pin counts only when it is exact and
 * no other home carries it — 1,635 of 1,893 open homes shared theirs with another on 2026-12-15, all of them area centres.
 */
import { db } from "@/lib/db";
import type { ConfirmLang, MeetingSpot } from "./deal-pure";
import { meetingSpot } from "./viewing-loop-pure";
import { readState, writeState } from "./wa-state";

const homeSpotKey = (listingId: number) => `home-spot:${listingId}`;

export const saveHomeSpot = (listingId: number, place: string, at: Date) => writeState(homeSpotKey(listingId), { place, at: at.toISOString() });

/** The place for this viewing: what the broker said now, else what they said before, else an exact pin, else only the area. */
export async function homeSpot(listingId: number, place: string | null | undefined, lang: ConfirmLang = "en"): Promise<MeetingSpot> {
  const known = place?.trim() || (await readState<{ place: string | null }>(homeSpotKey(listingId), { place: null }).catch(() => ({ place: null }))).place;
  if (known) return meetingSpot(known, null, lang);
  const loc = await db.listing
    .findUnique({ where: { id: listingId }, select: { location: { select: { latitude: true, longitude: true, neighbourhood: true, sector: true } } } })
    .then((l) => l?.location ?? null)
    .catch(() => null);
  if (!loc) return null;
  // A pin two homes share is an area's, not a house's. If the count fails the pin is not trusted.
  const others = await db.listing.count({ where: { id: { not: listingId }, location: { latitude: loc.latitude, longitude: loc.longitude } } }).catch(() => 1);
  return meetingSpot(null, others > 0 ? { ...loc, latitude: null, longitude: null } : loc, lang);
}

/** A place a person can walk to, not just an area's name. */
export const isExact = (spot: MeetingSpot): boolean => spot?.kind === "place" || spot?.kind === "pin";
