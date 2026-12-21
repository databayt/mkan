import "server-only";

/**
 * Which of our homes another account's TikTok ad shows (ad-match-pure.ts has the rules and the words). The link is
 * followed to its post (tiktok-link.ts), the post id is looked up as a scraped ad's source (homeForVideoId), and when
 * that finds nothing the account's own open homes are narrowed by the rent, size and area the tenant gave. Never
 * throws into the chat: the caller catches.
 */
import { db } from "@/lib/db";
import { parseBrokerReply } from "./broker-reply";
import { adNotOursNote, isOwnAccount, ownPostNote, pickAdCandidate, pickOwnPost, tiktokAccountOf, type AdCandidate, type AdHints } from "./ad-match-pure";
import { expandTikTokLink, homeForVideoId } from "./tiktok-link";
import { tiktokLink, videoIdOf, withoutTikTokLink } from "./tiktok-link-pure";
import type { ListingHints } from "./media-in-pure";

export interface AdLookup {
  /** Our listing the ad shows, or null. */
  home: number | null;
  account: string | null;
  videoId: string | null;
  /** Where the account's broker works, to say "2 like it in <area>" when the tenant named none. */
  area: string | null;
}

const title = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : s);

/** What the words beside a link say of the home: "150k, 2 bedrooms, Kabeza". */
export function hintsFromWords(words: string): AdHints {
  const r = parseBrokerReply(words);
  return { rent: r.price ?? null, bedrooms: r.bedrooms ?? null, area: r.place ?? null };
}

/** The home one of our own posts shows (last 90 days, taken ones too: they are told it is taken). */
export async function homeForOwnPost(hints: AdHints): Promise<number | null> {
  const posts = await db.tikTokPost.findMany({ where: { status: "POSTED", postedAt: { gte: new Date(Date.now() - 90 * 86_400_000) } }, orderBy: { postedAt: "desc" }, take: 400, select: { listingId: true } });
  const ids = [...new Set(posts.map((p) => p.listingId))];
  if (!ids.length) return null;
  const homes = await db.listing.findMany({ where: { id: { in: ids } }, select: { id: true, priceMonth: true, bedrooms: true, location: { select: { neighbourhood: true, address: true } } } });
  const byId = new Map(homes.map((h) => [h.id, h]));
  const cands: AdCandidate[] = ids.flatMap((id) => {
    const h = byId.get(id);
    return h ? [{ id, rent: h.priceMonth != null ? Number(h.priceMonth) : null, bedrooms: h.bedrooms, area: h.location?.address ?? h.location?.neighbourhood ?? null }] : [];
  });
  return pickOwnPost(cands, hints);
}

/** The account's open homes, narrowed by `hints`; with the broker's own area. */
export async function homeForAccount(account: string, hints: AdHints): Promise<{ home: number | null; area: string | null }> {
  const handle = account.replace(/^@/, "");
  const brokers = await db.broker.findMany({
    where: { OR: [{ tiktokHandle: { equals: handle, mode: "insensitive" } }, { tiktokHandle: { equals: `@${handle}`, mode: "insensitive" } }] },
    select: { id: true, districts: true, neighbourhoods: true },
    take: 3,
  });
  if (brokers.length === 0) return { home: null, area: null };
  const area = brokers.map((b) => b.neighbourhoods[0] ?? b.districts[0]).find(Boolean) ?? null;
  const rows = await db.listingBroker.findMany({
    where: { brokerId: { in: brokers.map((b) => b.id) }, listing: { lostAt: null } },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { listing: { select: { id: true, priceMonth: true, bedrooms: true, location: { select: { neighbourhood: true, address: true } } } } },
  });
  const cands: AdCandidate[] = rows.map((r) => ({ id: r.listing.id, rent: r.listing.priceMonth != null ? Number(r.listing.priceMonth) : null, bedrooms: r.listing.bedrooms, area: r.listing.location?.neighbourhood ?? r.listing.location?.address ?? null }));
  return { home: pickAdCandidate(cands, hints), area: area ? title(area) : null };
}

/** The listing a TikTok link in `text` shows, by video id first, then by its account and the words beside it. Null when there is no link. */
export async function resolveTikTokAd(text: string): Promise<AdLookup | null> {
  const link = tiktokLink(text);
  if (!link) return null;
  const post = await expandTikTokLink(link);
  const videoId = videoIdOf(post ?? "");
  const account = tiktokAccountOf(post);
  let home = videoId ? await homeForVideoId(videoId) : null;
  let area: string | null = null;
  if (!home && isOwnAccount(account)) home = await homeForOwnPost(hintsFromWords(withoutTikTokLink(text)));
  else if (!home && account) {
    const found = await homeForAccount(account, hintsFromWords(withoutTikTokLink(text)));
    home = found.home;
    area = found.area;
  }
  return { home, account, videoId, area };
}

/** A screenshot's read (media-in.ts): the home it shows by the account and facts it read, or the note that it is not ours. */
export async function matchAdHints(hints: ListingHints | undefined): Promise<{ home: number | null; note: string | null }> {
  const handle = hints?.brokerHandle;
  if (!hints || !handle) return { home: null, note: null };
  if (isOwnAccount(handle)) {
    const own = await homeForOwnPost({ rent: hints.rent ?? null, bedrooms: hints.bedrooms ?? null, area: hints.area ?? null });
    return own ? { home: own, note: null } : { home: null, note: ownPostNote };
  }
  const { home } = await homeForAccount(handle, { rent: hints.rent ?? null, bedrooms: hints.bedrooms ?? null, area: hints.area ?? null });
  return home ? { home, note: null } : { home: null, note: adNotOursNote(handle) };
}
