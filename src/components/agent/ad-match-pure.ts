/**
 * Another account's TikTok ad, shown to Mkan by a tenant (2026-11-29) — pure half. Tenants paste a TikTok link or a
 * screenshot of an ad that is not Mkan's post and ask "is this available?"; the line said "I can't tell which home is
 * in your video" and stopped. The ad is looked up by its video id (tiktok-link.ts), then by its account with the rent,
 * size or area the tenant or the screenshot gave. A match is that home's pin; no match is an honest "not with us yet",
 * two homes like it, and an offer to ask that broker. ad-match.ts does the lookups.
 */
import type { WaLang } from "./whatsapp-format";

/** The account in a TikTok post URL: `tiktok.com/@name/video/123` → "name". */
export const tiktokAccountOf = (url: string | null | undefined): string | null => url?.match(/tiktok\.com\/@([\w.-]{2,40})\//i)?.[1]?.toLowerCase() ?? null;

export interface AdHints {
  rent?: number | null;
  bedrooms?: number | null;
  area?: string | null;
}
export interface AdCandidate {
  id: number;
  rent: number | null;
  bedrooms: number | null;
  area: string | null;
}

/** A rent within this share of the ad's is the same rent said loosely ("150k" for 145,000). */
const RENT_TOLERANCE = 0.08;

/**
 * The one candidate the hints name, or null. With hints, a candidate must fit every one given and be the only one that
 * does; with none, an account that has exactly one open home is that home. Never a guess between two.
 */
export function pickAdCandidate(cands: readonly AdCandidate[], hints: AdHints): number | null {
  const given = [hints.rent != null, hints.bedrooms != null, !!hints.area].filter(Boolean).length;
  if (given === 0) return cands.length === 1 ? cands[0]!.id : null;
  const fits = cands.filter((c) => {
    if (hints.rent != null && (c.rent == null || Math.abs(c.rent - hints.rent) > hints.rent * RENT_TOLERANCE)) return false;
    if (hints.bedrooms != null && c.bedrooms !== hints.bedrooms) return false;
    if (hints.area && !(c.area ?? "").toLowerCase().includes(hints.area.toLowerCase())) return false;
    return true;
  });
  return fits.length === 1 ? fits[0]!.id : null;
}

/**
 * "That one isn't with us yet": said when an ad is not one of ours. With an area it leads into two homes like it (the
 * turn's own list follows); without one it asks for the area and budget so it never ends on "no code".
 */
export function notWithUsText(lang: WaLang, area?: string | null): string {
  if (lang === "ar") {
    return area
      ? `هذا الإعلان ليس عندنا بعد. هذه منازل مشابهة في ${area}، ويمكننا أن نسأل صاحبه لك.`
      : "هذا الإعلان ليس عندنا بعد، ويمكننا أن نسأل صاحبه لك. أخبرني بالمنطقة والميزانية وسأعرض عليك منزلين مشابهين.";
  }
  if (lang === "rw") {
    return area
      ? `Iyo nzu ntiragera iwacu. Dore izisa na yo i ${area}, kandi dushobora kubaza uwayishyize kuri TikTok.`
      : "Iyo nzu ntiragera iwacu, kandi dushobora kubaza uwayishyize kuri TikTok. Mbwira agace n'amafaranga ufite maze nkwereke ebyiri zisa na yo.";
  }
  if (lang === "fr") {
    return area
      ? `Celui-ci n'est pas encore chez nous. Voici des logements proches à ${area}, et nous pouvons interroger cet agent pour vous.`
      : "Celui-ci n'est pas encore chez nous, et nous pouvons interroger cet agent pour vous. Dites-moi le quartier et votre budget, je vous en montre 2 comme celui-ci.";
  }
  if (lang === "sw") {
    return area
      ? `Hiyo bado haipo kwetu. Hizi ni nyumba zinazofanana nayo ${area}, na tunaweza kumuuliza dalali huyo kwa ajili yako.`
      : "Hiyo bado haipo kwetu, na tunaweza kumuuliza dalali huyo kwa ajili yako. Niambie eneo na bajeti yako nikuonyeshe mbili zinazofanana nayo.";
  }
  return area
    ? `That one isn't with us yet. Here are some like it in ${area}, and we can ask that broker for you.`
    : "That one isn't with us yet, and we can ask that broker for you. Tell me the area and your budget and I'll show you 2 like it.";
}

/** Mkan's own TikTok page, as a screenshot or a link names it ("@Mkan", "mkan.rw"): never "another account's ad" (12-11..12-20: five tenants were told our own post was not ours). */
export const isOwnAccount = (handle: string | null | undefined, page: string | undefined = process.env.TIKTOK_PAGE_HANDLE): boolean => {
  const h = (handle ?? "").trim().replace(/^@/, "").toLowerCase();
  return !!h && (h === "mkan" || h === "mkan.rw" || h === (page ?? "").trim().replace(/^@/, "").toLowerCase());
};

/**
 * Which of our own posts a screenshot shows, newest first in `posts`. The rent decides, then the rooms, then the area: an area is
 * spelled many ways ("Gahanga" / "Gahunga"), so it only chooses between homes and never rules the only one out. Two posts alike
 * in all of it is no guess: null.
 */
export function pickOwnPost(posts: readonly AdCandidate[], hints: AdHints): number | null {
  if (hints.rent == null && hints.bedrooms == null && !hints.area) return null;
  let fits = [...posts];
  if (hints.rent != null) fits = fits.filter((c) => c.rent != null && Math.abs(c.rent - hints.rent!) <= hints.rent! * 0.02);
  if (hints.bedrooms != null) fits = fits.filter((c) => c.bedrooms == null || c.bedrooms === hints.bedrooms);
  if (fits.length > 1 && hints.area) {
    const want = hints.area.toLowerCase();
    const near = fits.filter((c) => c.area && (c.area.toLowerCase().includes(want) || want.includes(c.area.toLowerCase())));
    if (near.length) fits = near;
  }
  // Without the rent only a full match on the rest is worth trusting.
  if (hints.rent == null && (hints.bedrooms == null || !hints.area)) return null;
  return fits.length === 1 ? fits[0]!.id : null;
}

/** Our own post, but which one is not certain: ask, never say it is not ours. */
export const ownPostNote = "[this is Mkan's own TikTok post; which home it shows is not certain: never say it is not ours, search with what the picture says and ask if the closest is the one, or for the number written in the post's caption]";

/** The line a screenshot read adds to the turn: the ad names no home of ours. */
export const adNotOursNote = (handle: string | null): string => `[this ad${handle ? ` by ${handle}` : ""} is not one of Mkan's homes yet: say so, show two like it, and offer to ask that broker]`;
