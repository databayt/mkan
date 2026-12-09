/**
 * The home photos that follow a tenant's WhatsApp reply (2026-11-29). Tenants asked "could you send photos",
 * "can I see the video" and the replies were text and links only; the cover of the top home now goes as a native
 * image after the text. One photo by default (the first home is the one the reply leads with), two when the
 * tenant asked to see them. Each carries a three-line caption: title, rent · area · code, the reason it fits.
 * Pure: wa-tenant.ts sends them.
 */
import type { HomeMedia } from "./whatsapp-format";

/** The most photos one reply sends. */
export const MEDIA_MAX = 2;

/** "Send photos", "can I see the video", "you have pictures?" — the tenant asked to SEE the home. */
const ASKS_TO_SEE = /\b(?:photos?|pictures?|pics?|images?|videos?|clips?|see (?:it|them|the|inside)|show me|amafoto|ifoto|videwo|voir|montre)\b|صور|فيديو/i;
export const asksToSee = (text: string | null | undefined): boolean => ASKS_TO_SEE.test(text ?? "");

/** The Mkan code of a home, as printed on its video and its page. */
export const homeCode = (id: number): string => `K${id}`;

/**
 * The caption as it goes out. It used to end with the home's code ("· K6523"); a code is an id, not something a person
 * says, so the caption is now only what it already says (Track E, 2026-12-09).
 */
export function captionWithCode(m: Pick<HomeMedia, "id" | "caption">): string {
  return m.caption.split("\n").filter(Boolean).join("\n");
}

/** The photos to send for a reply: the top home's, plus the second when the tenant asked to see them. Never more than MEDIA_MAX. */
export function pickHomeMedia(media: readonly HomeMedia[], tenantText?: string | null): HomeMedia[] {
  // Media the driver chose itself (a video, or a few photos of the one home) goes as it is.
  if (media.length && media.every((m) => m.ready)) return [...media];
  const n = Math.min(MEDIA_MAX, asksToSee(tenantText) ? 2 : 1);
  return media.slice(0, n).map((m) => ({ ...m, caption: captionWithCode(m) }));
}

// ── the broker's way: the video, else a few photos (driver.ts show_homes) ───────────────────────

export interface HomeVisualRow {
  id: number;
  videoUrl: string | null;
  photoUrls: string[];
}

const HTTPS_VIDEO = /^https:\/\/[^\s]+\.(?:mp4|mov)(?:\?[^\s]*)?$/i;
const HTTPS_PHOTO = /^https:\/\/\S+$/i;

/** The video when the home has a clean one, else up to `photos` photos (https only). No caption: the message says it. */
export function pickVisuals(row: HomeVisualRow, photos = 3): HomeMedia[] {
  if (row.videoUrl && HTTPS_VIDEO.test(row.videoUrl)) return [{ id: row.id, url: row.videoUrl, caption: "", kind: "video", ready: true }];
  return row.photoUrls
    .filter((u) => HTTPS_PHOTO.test(u))
    .slice(0, Math.max(0, photos))
    .map((url) => ({ id: row.id, url, caption: "", kind: "image" as const, ready: true }));
}
