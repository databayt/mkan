import "server-only";

/**
 * What goes with a home on WhatsApp, the way a broker sends it (Track E, 2026-12-09): the home's own video when it has
 * one (`Listing.videoUrl`: the broker's TikTok cleaned of their text, number and spoken contact, `pnpm tt:web`), else one
 * to three photos. Never the raw TikTok (it carries the broker's number). The words follow as a message; the media has no
 * caption of its own, so the text is the only place a price or an area is said.
 */
import { db } from "@/lib/db";
import { pickVisuals, type HomeVisualRow } from "./wa-media-pure";
import type { HomeMedia } from "./whatsapp-format";
import type { ShortlistItem } from "./types";

/** The media for the homes just shown: one video or up to `photos` photos per home, in order. Never throws. */
export async function homeVisuals(items: readonly ShortlistItem[], opts: { photos?: number } = {}): Promise<HomeMedia[]> {
  if (!items.length) return [];
  const rows = await db.listing
    .findMany({ where: { id: { in: items.map((i) => i.id) } }, select: { id: true, videoUrl: true, photoUrls: true } })
    .catch(() => [] as HomeVisualRow[]);
  const byId = new Map(rows.map((r) => [r.id, r as HomeVisualRow]));
  return items.flatMap((item) => pickVisuals(byId.get(item.id) ?? { id: item.id, videoUrl: null, photoUrls: item.photo ? [item.photo] : [] }, opts.photos ?? (items.length === 1 ? 3 : 1)));
}
