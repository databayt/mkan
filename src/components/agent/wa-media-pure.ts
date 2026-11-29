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

/** The caption's second line (rent · area) ends with the home's code; a one-line caption gets it appended. */
export function captionWithCode(m: Pick<HomeMedia, "id" | "caption">): string {
  const lines = m.caption.split("\n").filter(Boolean);
  const code = homeCode(m.id);
  if (lines.some((l) => l.includes(code))) return lines.join("\n");
  if (lines.length >= 2) lines[1] = `${lines[1]} · ${code}`;
  else lines.push(code);
  return lines.join("\n");
}

/** The photos to send for a reply: the top home's, plus the second when the tenant asked to see them. Never more than MEDIA_MAX. */
export function pickHomeMedia(media: readonly HomeMedia[], tenantText?: string | null): HomeMedia[] {
  const n = Math.min(MEDIA_MAX, asksToSee(tenantText) ? 2 : 1);
  return media.slice(0, n).map((m) => ({ ...m, caption: captionWithCode(m) }));
}
