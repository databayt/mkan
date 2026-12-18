/**
 * Which room each photo of a home shows, and how the photo tour lays them out (databayt/mkan#169).
 * `Listing.photoRooms` is keyed by photo URL, so reordering photos keeps the labels. Pure: the tour,
 * the labelling script and the mastering scripts all read it.
 */

export const ROOMS = [
  "living_room",
  "kitchen",
  "dining",
  "bedroom",
  "bedrooms",
  "bedroom_double",
  "bedroom_twin",
  "bathroom",
  "reception",
  "seating",
  "campfire",
  "beach",
  "diving",
  "exterior",
  "building",
  "nearby",
] as const;
export type Room = (typeof ROOMS)[number];

export interface PhotoRoom {
  room: Room;
  /** "Bedroom 2" — only where the photos prove which room it is. */
  n?: number;
  /** Taller than wide. */
  portrait?: boolean;
}
export type PhotoRooms = Record<string, PhotoRoom>;

/** The stored JSON, keeping only entries that are well formed. */
export function parsePhotoRooms(json: unknown): PhotoRooms {
  if (!json || typeof json !== "object" || Array.isArray(json)) return {};
  const out: PhotoRooms = {};
  for (const [url, v] of Object.entries(json)) {
    const e = v as Partial<PhotoRoom> | null;
    if (!e || !ROOMS.includes(e.room as Room)) continue;
    out[url] = {
      room: e.room as Room,
      ...(Number.isInteger(e.n) && (e.n as number) > 0 ? { n: e.n } : {}),
      ...(e.portrait === true ? { portrait: true } : {}),
    };
  }
  return out;
}

export interface TourPhoto {
  url: string;
  portrait: boolean;
}
export interface TourSection {
  /** DOM id, unique in the tour. */
  id: string;
  /** null: photos nobody has labelled. */
  room: Room | null;
  n?: number;
  photos: TourPhoto[];
}

/** Photos grouped by room in the order the rooms first appear; unlabelled photos come last. */
export function tourSections(photoUrls: string[], json: unknown): TourSection[] {
  const rooms = parsePhotoRooms(json);
  const byId = new Map<string, TourSection>();
  const rest: TourSection = { id: "room-all", room: null, photos: [] };
  for (const url of photoUrls) {
    const r = rooms[url];
    if (!r) {
      rest.photos.push({ url, portrait: false });
      continue;
    }
    const id = `room-${r.room}${r.n ? `-${r.n}` : ""}`;
    const s = byId.get(id) ?? { id, room: r.room, ...(r.n ? { n: r.n } : {}), photos: [] };
    s.photos.push({ url, portrait: !!r.portrait });
    byId.set(id, s);
  }
  return [...byId.values(), ...(rest.photos.length > 0 ? [rest] : [])];
}

export type TourLine = { kind: "full" | "pair" | "half"; portrait: boolean; photos: TourPhoto[] };

/** One room's photos as lines: a wide photo, then a pair, then a wide one. A portrait never goes full width. */
export function tourLines(photos: TourPhoto[]): TourLine[] {
  const lines: TourLine[] = [];
  let i = 0;
  while (i < photos.length) {
    const a = photos[i] as TourPhoto;
    const b = photos[i + 1];
    const wideTurn = lines.at(-1)?.kind !== "full";
    if (!a.portrait && (wideTurn || !b)) {
      lines.push({ kind: "full", portrait: false, photos: [a] });
      i += 1;
    } else if (b) {
      lines.push({ kind: "pair", portrait: a.portrait && b.portrait, photos: [a, b] });
      i += 2;
    } else {
      lines.push({ kind: "half", portrait: true, photos: [a] });
      i += 1;
    }
  }
  return lines;
}

/** The labels after one photo's URL changes (mastering swaps it, revert swaps it back). Null: nothing to move. */
export function movePhotoRoom(json: unknown, from: string, to: string): PhotoRooms | null {
  const rooms = parsePhotoRooms(json);
  const r = rooms[from];
  if (!r || from === to) return null;
  const { [from]: _gone, ...rest } = rooms;
  return { ...rest, [to]: r };
}
