/**
 * Photos made from a home's own video (scripts/crm/tiktok-photos.ts, 2026-12-18). Their place on the CDN says
 * what they are, so no column is needed: `…/uploads/tiktok/<video id>/photos/<stamp>/<room>-<n>.webp`.
 * The intake's raw stills sit one level up (`…/<video id>/3.jpg`) and are never shown over the video.
 * Pure: safe in the browser, in tests and in scripts.
 */
export const ROOMS = ["living", "dining", "kitchen", "bedroom", "bathroom", "hallway", "outside", "view", "detail"] as const;
export type Room = (typeof ROOMS)[number];

const HOME_PHOTO = /\/uploads\/tiktok\/\d+\/photos\/[^/]+\/([a-z]+)-\d+\.webp$/;

/** The room in the photo's name, or null when the photo was not made from the video. */
export function roomOf(url: string): Room | null {
  const r = HOME_PHOTO.exec(url)?.[1];
  return r && (ROOMS as readonly string[]).includes(r) ? (r as Room) : null;
}

/** True when the home's whole gallery was made from its video: one old still among them and it does not count. */
export function hasHomePhotos(urls: readonly string[] | null | undefined): boolean {
  return !!urls?.length && urls.every((u) => roomOf(u) !== null);
}

/** The one picture that stands for a home: the first its page shows. */
export function coverPhoto(l: { photoUrls?: readonly string[] | null; photo?: string | null; videoUrl?: string | null; videoPosterUrl?: string | null }): string | null {
  return pagePhotos({ ...l, photoUrls: l.photoUrls ?? (l.photo ? [l.photo] : []) })[0] ?? null;
}

/**
 * The pictures a home's page shows, cover first: never a video (Abdout, 2026-12-23). Photos made from the video when
 * there are any; a home that still has only its video shows that video's checked cover alone, never the raw stills
 * the intake kept, which carry brokers' numbers and people.
 */
export function pagePhotos(l: { photoUrls?: readonly string[] | null; videoUrl?: string | null; videoPosterUrl?: string | null }): string[] {
  const photos = (l.photoUrls ?? []).filter(Boolean);
  if (hasHomePhotos(photos) || !l.videoUrl) return [...photos];
  return l.videoPosterUrl ? [l.videoPosterUrl] : [];
}

/** The gallery by room, rooms in the order they first appear. */
export function byRoom(urls: readonly string[]): { room: Room; urls: string[] }[] {
  const out: { room: Room; urls: string[] }[] = [];
  for (const u of urls) {
    const room = roomOf(u);
    if (!room) continue;
    const has = out.find((g) => g.room === room);
    if (has) has.urls.push(u);
    else out.push({ room, urls: [u] });
  }
  return out;
}
