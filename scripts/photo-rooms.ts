/**
 * Writes the room label of every photo of the nightly homes (databayt/mkan#169), read from the photos.
 *
 *   pnpm exec tsx --env-file=.env scripts/photo-rooms.ts            dry run: prints what it would write
 *   pnpm exec tsx --env-file=.env scripts/photo-rooms.ts --apply    writes Listing.photoRooms
 *
 * Positions are 1-based places in photoUrls on 2026-12-18. The photo count must still match, so a
 * gallery edited since then is skipped, never mislabelled.
 */
import sharp from "sharp";
import { db } from "@/lib/db";
import type { PhotoRoom, PhotoRooms, Room } from "@/lib/photo-rooms";

type Label = [room: Room, positions: number[], n?: number];
const HOMES: Record<string, { photos: number; labels: Label[] }> = {
  // Arous diving camp
  "1006-01": {
    photos: 17,
    labels: [
      ["exterior", [1, 7, 8, 15]],
      ["dining", [2]],
      ["beach", [3, 4, 9, 10, 11, 14, 16]],
      ["seating", [5]],
      ["campfire", [6]],
      ["diving", [12, 13]],
      ["bedrooms", [17]],
    ],
  },
  // Mirak hotel suites
  "1004-01": {
    photos: 21,
    labels: [
      ["bedroom_double", [1, 7]],
      ["living_room", [2, 4, 8, 9, 12]],
      ["kitchen", [3, 10, 11]],
      ["reception", [5, 16, 19, 20]],
      ["bedroom_twin", [6, 13, 14]],
      ["building", [15]],
      ["nearby", [17, 18]],
      ["exterior", [21]],
    ],
  },
  // Which bed belongs to which bedroom cannot be told from these, so they are not numbered.
  "0001-01": { photos: 9, labels: [["living_room", [1]], ["bedrooms", [2, 3, 4, 5, 6]], ["kitchen", [7, 8]], ["bathroom", [9]]] },
  "0001-07": { photos: 8, labels: [["living_room", [1, 2, 3]], ["bedroom", [4], 1], ["bedroom", [5], 2], ["kitchen", [6]], ["bathroom", [7, 8]]] },
  "0001-02": { photos: 5, labels: [["living_room", [1, 2, 3, 5]], ["bedroom", [4]]] },
};

async function isPortrait(url: string): Promise<boolean> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const m = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
  const turned = (m.orientation ?? 1) >= 5;
  return turned ? (m.width ?? 0) > (m.height ?? 0) : (m.height ?? 0) > (m.width ?? 0);
}

async function main() {
  const apply = process.argv.includes("--apply");
  for (const [code, home] of Object.entries(HOMES)) {
    const listing = await db.listing.findFirst({ where: { code }, select: { id: true, photoUrls: true } });
    if (!listing || listing.photoUrls.length !== home.photos) {
      console.log(`SKIP ${code}: ${listing ? `${listing.photoUrls.length} photos, expected ${home.photos}` : "not found"}`);
      continue;
    }
    const byPosition = new Map(home.labels.flatMap(([room, at, n]) => at.map((p) => [p, { room, ...(n ? { n } : {}) }] as const)));
    const entries = await Promise.all(
      listing.photoUrls.map(async (url, i): Promise<[string, PhotoRoom]> => {
        const label = byPosition.get(i + 1);
        if (!label) throw new Error(`${code}: photo ${i + 1} has no label`);
        return [url, { ...label, ...((await isPortrait(url)) ? { portrait: true } : {}) }];
      })
    );
    const photoRooms: PhotoRooms = Object.fromEntries(entries);
    console.log(`${code}: ${home.labels.map(([r, at, n]) => `${r}${n ? ` ${n}` : ""} [${at.join(",")}]`).join(" · ")}`);
    if (apply) await db.listing.update({ where: { id: listing.id }, data: { photoRooms: { ...photoRooms } as object } });
  }
  console.log(apply ? "written" : "dry run — nothing written");
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
