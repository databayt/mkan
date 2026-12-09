/**
 * TikTok comments → one short reply (lever 15, flag TIKTOK_COMMENTS=1; 2026-11-30). A viewer who asks "how much?" or
 * "where?" under one of our last posts gets ONE reply: the home's code and the WhatsApp number — the same two things the
 * caption says, where the question was asked. Pure core; tiktok-inbox.ts reads the comments in the hidden vault page and types the reply.
 *
 * Rules: a question about the price, the place or whether it is free (English, Kinyarwanda, French) or a plain ask for
 * the contact; never our own comments, never a comment with a phone number or a link in it (a broker or a spammer),
 * never the same comment twice, at most 20 replies a Kigali day, and a failed reply is not retried within the pass.
 */
/** Replies a Kigali day, posts read, and the days a replied id is remembered. */
export const COMMENTS_PER_DAY = 20;
export const COMMENT_POSTS = 10;
const KEEP_DAYS = 30;
/** Where a viewer is sent: the chat link, never the bare number (it invited phone calls; issue #129). The same line as the caption's. */
export const COMMENT_WHATSAPP = 'wa.me/250780984777';
export const COMMENTS_KEY = 'tt-comments';

export const commentsOn = (env: Record<string, string | undefined> = process.env): boolean => env.TIKTOK_COMMENTS === '1';

export type CommentKind = 'price' | 'place' | 'free' | 'contact';
export type CommentLang = 'en' | 'rw' | 'fr';

// One list per language and kind. Word boundaries are \b on ASCII; the patterns are plain on purpose — a question we
// miss costs one reply, a statement we answer costs a viewer's patience.
const RULES: { kind: CommentKind; lang: CommentLang; re: RegExp }[] = [
  { kind: 'price', lang: 'en', re: /\b(how\s+much|price|prize|cost|rent(?:al)?\s+(?:is|per|a)|monthly|per\s+month|a\s+month|deposit|negotiable)\b/i },
  { kind: 'price', lang: 'rw', re: /\b(angahe|ni\s+angahe|igiciro|ikiguzi|ayahe|ni\s+ayahe|amafaranga|ku\s+kwezi)\b/i },
  { kind: 'price', lang: 'fr', re: /\b(combien|prix|loyer|tarif|co[uû]t|mensuel)\b/i },
  { kind: 'place', lang: 'en', re: /\b(where|location|address|which\s+(?:area|district|part|street|sector)|what\s+(?:area|district|part))\b/i },
  { kind: 'place', lang: 'rw', re: /\b(ni\s+he|ni\s+hehe|i\s+hehe|aho\s+iri|ahantu|aho\s+ikorera|ni\s+mu\s+kihe|mu\s+kihe)\b/i },
  { kind: 'place', lang: 'fr', re: /\b(o[uù]\s+(?:est|se\s+trouve|c['’]est)|adresse|quartier|localisation|situ[eé])\b/i },
  { kind: 'free', lang: 'en', re: /\b(available|still\s+(?:free|there|open|available)|is\s+it\s+(?:free|taken|rented|open)|taken\s+yet)\b/i },
  { kind: 'free', lang: 'rw', re: /\b(irahari|iracyahari|ihari|iracyafite|yarafashwe|yarakodeshejwe|irafite\s+nyirayo)\b/i },
  { kind: 'free', lang: 'fr', re: /\b(disponible|encore\s+(?:libre|disponible|l[aà])|toujours\s+(?:libre|disponible))\b/i },
  { kind: 'contact', lang: 'en', re: /\b(contact|whats\s?app|phone|number|call\s+me|interested|dm\s+me)\b/i },
  { kind: 'contact', lang: 'rw', re: /\b(nimero|numero|telefone|nshaka|ndashaka|nifuza|mwampa)\b/i },
  { kind: 'contact', lang: 'fr', re: /\b(num[eé]ro|contact|int[eé]ress[eé]e?|t[eé]l[eé]phone)\b/i },
];
const SPAM = /(https?:\/\/|www\.|\.com\b|@\w{3,}|(?:\+?\d[\d\s().-]{7,}\d)|follow\s*(?:me|back)|sub4sub|f4f|check\s+my\s+(?:page|profile)|promo)/i;

/** What a comment asks, in which language; null for anything that is not a question we answer. The price, place and "free" words win over a bare contact ask. */
export function classifyComment(text: string | null | undefined): { kind: CommentKind; lang: CommentLang } | null {
  const t = (text ?? '').trim();
  if (t.length < 3 || t.length > 240 || SPAM.test(t)) return null;
  for (const kind of ['price', 'place', 'free', 'contact'] as const) {
    // The language is the first list of that kind that matches; a comment in two languages gets the one it matched first.
    const hit = RULES.find((r) => r.kind === kind && r.re.test(t));
    if (hit) return { kind, lang: hit.lang };
  }
  return null;
}

/** The one reply: the code, then WhatsApp and the number, in the asker's language. */
export function commentReply(code: string, lang: CommentLang = 'en'): string {
  const link = `${COMMENT_WHATSAPP}?text=${encodeURIComponent(`send ${code} s:tiktok`)}`;
  if (lang === 'rw') return `Ohereza ${code} kuri WhatsApp (ntitwakira): ${link}`;
  if (lang === 'fr') return `Envoyez ${code} sur WhatsApp (pas d'appels): ${link}`;
  return `Send ${code} on WhatsApp chat (no calls): ${link}`;
}

export interface SeenComment {
  /** The video's TikTok id and the commenter, as the page shows them. */
  videoId: string;
  author: string;
  text: string;
  /** A reply under another comment (level 2): not ours to answer. */
  isReply?: boolean;
}
export interface CommentState {
  /** The Kigali day the count below belongs to, and the replies sent that day. */
  day: string;
  n: number;
  /** Comment key → when it was answered. */
  replied: Record<string, string>;
}
export const emptyCommentState = (): CommentState => ({ day: '', n: 0, replied: {} });

/** The Kigali date (UTC+2, no summer time) of a moment: the day the 20-a-day budget counts in. */
export const kigaliDay = (now = Date.now()): string => new Date(now + 2 * 3_600_000).toISOString().slice(0, 10);

/** A comment's identity (the page gives none we can rely on): video, author and words, lower-cased and squeezed. */
export function commentKey(c: Pick<SeenComment, 'videoId' | 'author' | 'text'>): string {
  const words = c.text.toLowerCase().replace(/\s+/g, ' ').trim();
  let h = 5381;
  for (let i = 0; i < words.length; i++) h = ((h * 33) ^ words.charCodeAt(i)) >>> 0;
  return `${c.videoId}:${c.author.toLowerCase().replace(/^@/, '')}:${h.toString(36)}`;
}

/** Replies still allowed today (Kigali day). */
export const commentRoom = (state: CommentState, now = Date.now(), perDay = COMMENTS_PER_DAY): number => Math.max(0, perDay - (state.day === kigaliDay(now) ? state.n : 0));

export interface ReplyPick {
  key: string;
  comment: SeenComment;
  text: string;
  kind: CommentKind;
}

/**
 * What to answer from what was read: new questions only, our own comments and replies left alone, at most
 * `COMMENTS_PER_DAY` for the Kigali day (counting what an earlier pass already sent), one per comment. Oldest first as read.
 */
export function planReplies(
  seen: readonly SeenComment[],
  state: CommentState,
  opts: { own: string; codeOf: (videoId: string) => string | null; now?: number; perDay?: number },
): ReplyPick[] {
  const now = opts.now ?? Date.now();
  let room = commentRoom(state, now, opts.perDay);
  const own = opts.own.toLowerCase().replace(/^@/, '');
  const out: ReplyPick[] = [];
  const taken = new Set<string>();
  for (const c of seen) {
    if (room <= 0) break;
    if (c.isReply || c.author.toLowerCase().replace(/^@/, '') === own) continue;
    const key = commentKey(c);
    if (state.replied[key] || taken.has(key)) continue;
    const ask = classifyComment(c.text);
    const code = opts.codeOf(c.videoId);
    if (!ask || !code) continue;
    taken.add(key);
    out.push({ key, comment: c, text: commentReply(code, ask.lang), kind: ask.kind });
    room--;
  }
  return out;
}

/** The state after a reply went up: counted for today, remembered, and the ones older than a month forgotten. */
export function afterReply(state: CommentState, key: string, now = Date.now()): CommentState {
  const day = kigaliDay(now);
  const replied: Record<string, string> = {};
  for (const [k, at] of Object.entries({ ...state.replied, [key]: new Date(now).toISOString() })) if (now - Date.parse(at) < KEEP_DAYS * 86_400_000) replied[k] = at;
  return { day, n: (state.day === day ? state.n : 0) + 1, replied };
}
