/**
 * What a Kigali broker means in a WhatsApp reply. Brokers answer an ask in
 * free text and photo albums, not through the link: "500k", "Kibagabaga /
 * 2 bedrooms / 2 bathrooms / Price: 300k", "taken", "How much?". Read by
 * rules, pure, so the outbox (scripts/wa/outbox.ts) and the chat importer
 * (scripts/wa/chats.ts) read the same way and the tests pin the shapes.
 */
import { zoneNamed } from "@/lib/geo/kigali-zones";

export interface BrokerReply {
  /** RWF a month; null when the reply names no rent. */
  price: number | null;
  /** USD a month when the rent is quoted in dollars ("$800"). */
  priceUsd: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  /** The Kigali place the reply names, as written in the zone tree. */
  place: string | null;
  /** Zone slug of that place. */
  zoneSlug: string | null;
  furnished: boolean | null;
  /** RWF to visit, when stated ("visit fee 5k"). */
  visitFee: number | null;
  /** The home is gone: "taken", "N", "not available", "byaragiye". */
  gone: boolean;
  /** The broker asks before offering: "How much?", "Where", "Features&budget". */
  question: boolean;
  /** "Yes, still available", "Hi / It's available, when do you want to visit?", "Iyinzu irahari" — to "is this home still available?". */
  yes: boolean;
  /** Only a hello: "Hi", "Hello how are you?", "Muraho". */
  greeting: boolean;
  /** "Are you a bot?", "is this automatic?" — a person answers this one, never the inbox. */
  asksIfBot: boolean;
  /**
   * The broker cannot see the link or video we sent, or wants it again: "The video is not available", "Can you
   * send the link again or take a screenshot". About OUR link, never about the home, so it is never `gone`.
   */
  resend: boolean;
  /** They speak of being paid to show the home ("We charge 10k to show", "I don't show for free"): never an answer about the home. */
  feeTalk: boolean;
  /** They have nothing like it ("we don't have 4 bedrooms for 500k"): a no to the ask, never an offer. */
  hasNone: boolean;
}

const EMPTY_REPLY: BrokerReply = {
  price: null,
  priceUsd: null,
  bedrooms: null,
  bathrooms: null,
  place: null,
  zoneSlug: null,
  furnished: null,
  visitFee: null,
  gone: false,
  question: false,
  yes: false,
  greeting: false,
  asksIfBot: false,
  resend: false,
  feeTalk: false,
  hasNone: false,
};

/** Rents outside this band are fees, deposits or sale prices, not a month's rent. */
const RENT_MIN = 40_000;
const RENT_MAX = 15_000_000;

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’`]/g, "'")
    .toLowerCase();

/** "300k" → 300000, "1.2m" → 1200000, "400,000" → 400000, "350" (with k implied when < 5000 next to "price") handled by caller. */
function amount(digits: string, unit: string | undefined): number | null {
  const n = Number(digits.replace(/[\s,](?=\d{3}(?!\d))/g, "").replace(",", "."));
  if (!Number.isFinite(n)) return null;
  const u = (unit ?? "").toLowerCase();
  if (u === "k" || u === "k rwf" || u.startsWith("thousand")) return Math.round(n * 1_000);
  if (u === "m" || u.startsWith("million")) return Math.round(n * 1_000_000);
  return Math.round(n);
}

const MONEY = /(?:(rwf|frw|rf|\$|usd)\s*)?(\d{1,3}(?:[ ,]\d{3})+|\d+(?:[.,]\d+)?)\s*(k\b|m\b|million|thousand|rwf|frw|rf|\$|usd|dollars?)?/gi;
/** Words that make a nearby amount something other than the rent. */
const NOT_RENT = /visit|visiting|moto|fee|commission|komisiyo|deposit|caution|ingwate|transport|sale|sell|kugurisha|plot|land/;
const SALE = /\bfor sale\b|\bsale price\b|kugurisha|\b\d+(?:[.,]\d+)?\s*m(?:illion)?\b(?=[^\n]*\b(?:sale|sell)\b)/;

function money(text: string): { rwf: number[]; usd: number[]; fee: number | null } {
  const rwf: number[] = [];
  const usd: number[] = [];
  let fee: number | null = null;
  for (const m of text.matchAll(MONEY)) {
    const [whole, pre, digits, post] = m;
    if (!digits) continue;
    const at = m.index ?? 0;
    const before = text.slice(Math.max(0, at - 28), at);
    const after = text.slice(at + whole.length, at + whole.length + 12);
    // "2 bedrooms", "3 bathrooms", times and phone numbers are not money.
    if (/^\s*(?:bed|bath|br\b|ba\b|room|toilet|sitting|kitchen|month|mezi|am\b|pm\b|h\b|min|:)/.test(after)) continue;
    if (/\d{7,}/.test(digits.replace(/[ ,]/g, ""))) continue;
    const currency = `${pre ?? ""}${post ?? ""}`.toLowerCase();
    const isUsd = /\$|usd|dollar/.test(currency);
    const unit = post && /^(k|m|million|thousand)/i.test(post) ? post : undefined;
    let value = amount(digits, unit);
    if (value == null) continue;
    // "Price 350" in a rent conversation means 350k.
    if (!unit && !isUsd && value >= 50 && value < 5_000 && /price|rent|last|for\s*$|at\s*$|@\s*$/.test(before)) value *= 1_000;
    if (/visit|visiting|moto|viewing|showing/.test(before) || /^\s*(?:as |for |to )?(?:the )?(?:visit|viewing|view\b|show)/.test(after)) {
      if (!isUsd && value >= 1_000 && value <= 50_000) fee ??= value;
      continue;
    }
    if (NOT_RENT.test(before)) continue;
    if (isUsd) {
      if (value >= 100 && value <= 20_000) usd.push(value);
    } else if (value >= RENT_MIN && value <= RENT_MAX && (unit || currency || value >= 10_000)) {
      rwf.push(value);
    }
  }
  return { rwf, usd, fee };
}

const WORD_NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, single: 1, q: 1 };
const count = (s: string | undefined) => (s == null ? null : (WORD_NUM[s] ?? (Number.isFinite(Number(s)) ? Number(s) : null)));

const BEDROOMS = /\b(\d|one|two|three|four|five|six)\s*(?:-|\s)?(?:bed(?:room)?s?|br|bdr?m?s?|chambres?)\b|\bibyumba\s*(?:bi)?(\d)/;
const BATHROOMS = /\b(\d|one|two|three|four|q)\s*(?:-|\s)?(?:bath(?:room)?s?|ba\b|douches?)\b/;
const STUDIO = /\bstudio\b/;

const GONE = /^(?:n|no+|nope|taken|gone|rented|sold|not available|no longer available|already (?:taken|rented)|it(?:'?s| is| has been) taken|byaragiye|yagiye|ntayihari|ntiyihari|oldest post)\b/;
const GONE_ANYWHERE = /\b(?:already taken|has been taken|was taken|already rented|no longer available|not available anymore|byaragiye|oldest post|ntiyihari|ntayihari|yafashwe)\b|\b(?:it'?s|its|it is|is|was) (?:already )?(?:not available|taken|rented|gone)\b/;
/**
 * "Not still available", "isn't available": gone, wherever it stands in the reply (2026-12-14: read as free, the tenant was
 * told good news). Never the broker's own diary ("I'm not available today", "not available at 3").
 */
const NOT_FREE = /\b(?:not|no longer|isn'?t|never)\s+(?:still |longer |currently |yet |any ?more )?(?:available|free|vacant)\b(?!\s+(?:today|tomorrow|tonight|now|at|on|this|until|before|after|for (?:a )?(?:visit|viewing|call)))/;
const MYSELF_AWAY = /\b(?:i|we)(?:'?m| am|'?re| are)\s+(?:not|no longer)\b/;
/** Paid to show: "we charge 10k to show", "viewing is 5k", "I don't show properties for free". */
const FEE_TALK = /\b(?:viewing|visit(?:ing)?|showing)\s+(?:fee|is|costs?)\b[^.?!\n]{0,16}\d|\bcharge\b[^.?!\n]{0,24}\b(?:show|view|visit)|\b(?:show|view|visit)\w*\b[^.?!\n]{0,24}\bfor free\b|\bfrais de visite\b/;
const HAS_NONE = /\b(?:(?:i|we)\s+(?:do not|don'?t|dont|no longer)\s+have|(?:i|we) have (?:no|none)|nta(?:yo|zo)? (?:mfite|dufite)|je n'?ai pas|nous n'?avons pas)\b/;
const LINK_WORD = String.raw`(?:link|links|video|videos|vid|post|posts|reel|tiktok|screenshot|screen shot|photo|photos|picture|pictures|pic|pics|image|images|lien|vid[ée]o|publication|capture|ifoto|amafoto|videwo|linki)`;
const BROKEN_WORD = String.raw`(?:not available|unavailable|is not available|\w*n'?t available|not working|\w*n'?t work(?:ing)?|broken|expired|removed|deleted|not found|invalid|not open(?:ing)?|\w*n'?t open|\w*n'?t load|not loading|error|pas disponible|ne fonctionne pas|ne marche pas|ne s'ouvre pas|introuvable|ntifunguka|ntibifunguka|ntabwo (?:bifunguka|ikora|iboneka)|ntibonetse|ntikora)`;
/**
 * A reply about the link, video or screenshot we sent — not about the home. "The video is not available" is a
 * dead link (2026-11-20: read as "taken", the home was lost and the tenant told sorry). Kinyarwanda and French too.
 */
const RESEND = new RegExp(
  [
    `\\b${LINK_WORD}\\b(?:\\W+\\w+){0,4}?\\W+${BROKEN_WORD}`,
    `\\b(?:can'?t|cannot|can not|unable to|couldn'?t|could not|don'?t|doesn'?t|won'?t|not able to|impossible d'?e?|ntibishoboka|sinshobora)\\s+(?:to\\s+)?(?:(?:open|play|load|ouvrir|gufungura)\\b|(?:see|view|watch|access|voir|kureba)\\s+(?:the |this |your |that |it\\b)?\\s*${LINK_WORD}\\b)`,
    `\\b(?:send|share|resend|forward|post|renvoy\\w*|envoy\\w*|ohereza|wohereze|ongera wohereze|ongera ohereze)\\b[^.?!\\n]{0,40}\\b(?:again|once more|another time|a nouveau|encore|ukundi|nanone)\\b`,
    `\\bresend\\b|\\brenvoy(?:ez|er|e)\\b|\\bscreen ?shots?\\b|\\bcapture d'?[ée]cran\\b|\\bsend (?:me )?(?:the |a )?(?:link|video|post)\\b`,
    `\\bntifunguka\\b|\\bntibifunguka\\b`,
  ].join("|"),
);

/** One clause that says yes. Never "I am available" (the broker, not the home). */
const YES_CLAUSE =
  /^(?:yes|yeah|yep|yah|sure|available|still available|oui|disponible|yego|ndiyo)\b|\b(?:yes|yeah|yep|yego|ndiyo)\b|\b(?:it'?s|its|it is|is|still|ni) (?:still )?available\b|\b(?:iracyahari|irahari|igihari)\b/;
/** "Let me check if it is still available" is a promise, not an answer. */
const HEDGE = /\b(?:if|whether|check|checking|confirm|ask|asking|not sure|maybe)\b/;
/** Asking when you'll come means the home is there. */
const VISIT_QUESTION = /\bwhen (?:do|will|can) (?:you|u) (?:want to |like to )?(?:visit|come|see)\b/;

/**
 * A yes anywhere in the reply, clause by clause — brokers open with "Hello /
 * Nice to e-meet" before "It's available". A clause asked back ("Is it still
 * available?", "Yes?") is not an answer.
 */
function saysYes(t: string): boolean {
  if (VISIT_QUESTION.test(t)) return true;
  const parts = t.split(/([\n.!?,;])/);
  for (let i = 0; i < parts.length; i += 2) {
    const clause = parts[i]!.trim();
    if (!clause || parts[i + 1] === "?") continue;
    if (YES_CLAUSE.test(clause) && !HEDGE.test(clause)) return true;
  }
  return false;
}
const GREETING_WORDS = new Set("hi hii hiii hello helo hellow hey heyy hallo muraho mwiriwe mwaramutse bonjour salut habari jambo good morning afternoon evening day how are you u r doing amakuru nice to meet e emeet dear sir madam there bro".split(" "));
const GREETING_CORE = /\b(?:hi+|hel+o+w?|hey+|hallo|muraho|mwiriwe|mwaramutse|bonjour|salut|habari|jambo|good (?:morning|afternoon|evening|day))\b/;

/** Only a hello — nothing that answers or asks about the home. */
function isGreetingOnly(t: string): boolean {
  const words = t.replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean);
  return words.length > 0 && words.length <= 8 && GREETING_CORE.test(t) && words.every((w) => GREETING_WORDS.has(w));
}
const BOT_QUESTION = /\b(?:bot|robot|chatbot|automatic|automated|auto ?reply|ai)\b.*\?|\b(?:are|r) (?:you|u) (?:a )?(?:real|human|person|bot|robot|machine)\b|\bis this (?:a )?(?:bot|robot|machine|automatic|real person)\b|\bni robot\b|\buri umuntu\b/;
const QUESTION = /how much|what(?:'s| is) (?:the |your )?budget|budget\??$|features|details\??$|^where\??$|which (?:area|place|location)|single or (?:a )?family|for how many|when (?:do|will) you|ni angahe|amafaranga angahe/;

/**
 * "1" or "2" to an ask that offered them (broker-message.ts REPLY_MENU): the
 * digit alone ("1", "2.", "1️⃣"), or with words that agree ("1 yes", "2 taken",
 * "1 = still available"). "2 bedrooms" is not a 2; null when it is not a choice.
 */
export function menuChoice(text: string | null | undefined): 1 | 2 | null {
  const t = fold((text ?? "").replace(/[\uFE0F\u20E3]/g, "")).trim();
  const m = t.match(/^([12])(?![\d.,]\d)\s*[.)!:=,-]*\s*([\s\S]*)$/);
  if (!m) return null;
  const digit = m[1] === "1" ? 1 : 2;
  const rest = m[2]!.trim();
  if (!rest) return digit;
  const r = parseBrokerReply(rest);
  if (digit === 1 && r.yes && !r.gone) return 1;
  if (digit === 2 && (r.gone || /^(?:deja )?prise?\b/.test(rest))) return 2;
  return null;
}

/**
 * Read one broker message. `menu` — the ask it answers offered "1 = still
 * available, 2 = taken", so a digit is an answer; without it a bare digit means
 * nothing (it could be a count, a price, a slip).
 */
export function parseBrokerReply(text: string | null | undefined, opts: { menu?: boolean } = {}): BrokerReply {
  const raw = (text ?? "").trim();
  // Ids and links carry digit runs that are not money ("…F120E69305").
  const t = fold(raw)
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\b(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{10,}\b/g, " ")
    .replace(/[ \t]+/g, " ");
  const sale = SALE.test(t);
  const { rwf, usd, fee } = money(t);
  const bed = t.match(BEDROOMS);
  const bath = t.match(BATHROOMS);
  const zone = zoneNamed(raw);
  const unfurnished = /\bun-?furnished\b|\bempty\b|nta bikoresho/.test(t);
  const furnished = /\b(?:semi-? ?)?furnished\b|\bmeubl[ée]e?\b|ifite ibikoresho/.test(t.replace(/\bun-?furnished\b/g, " "));
  const bare = t.replace(/[^a-z ]/g, "").trim();
  // A dead link is not a taken home: "The video is not available" is about what we sent.
  const resend = RESEND.test(t);
  const feeTalk = FEE_TALK.test(t);
  const hasNone = !resend && HAS_NONE.test(t) && !ANOTHER_RE.test(t.replace(HAS_NONE, " "));
  const said = !resend && (GONE_ANYWHERE.test(t) || (NOT_FREE.test(t) && !MYSELF_AWAY.test(t)));
  // "No viewing is 5k" / "No problem, we charge 10k" open with a no that is not about the home. A home for sale is not one to rent.
  const gone = said || sale || (!resend && !feeTalk && !hasNone && !/^no (?:problem|worries|wahala|viewing|visit)\b/.test(bare) && GONE.test(bare));
  const hasOffer = rwf.length > 0 || usd.length > 0 || bed != null;
  const choice = opts.menu ? menuChoice(raw) : null;
  if (choice) return { ...EMPTY_REPLY, yes: choice === 1, gone: choice === 2 };
  return {
    price: sale || hasNone ? null : (rwf[0] ?? null),
    priceUsd: sale || hasNone ? null : (usd[0] ?? null),
    bedrooms: hasNone ? null : STUDIO.test(t) ? 0 : count(bed?.[1] ?? bed?.[2]),
    bathrooms: count(bath?.[1]),
    place: zone?.nameEn ?? null,
    zoneSlug: zone?.slug ?? null,
    furnished: unfurnished ? false : furnished ? true : null,
    visitFee: fee,
    gone: gone && (!hasOffer || sale),
    question: !hasOffer && QUESTION.test(t.trim()),
    yes: !resend && !gone && !hasNone && saysYes(t),
    greeting: isGreetingOnly(t),
    asksIfBot: BOT_QUESTION.test(t),
    resend: resend && !hasOffer,
    feeTalk,
    hasNone,
  };
}

const ANOTHER_RE = /\b(?:another|other (?:one|home|house|apartment|room|place)s?|one more|also (?:have|got)|(?:i|we) (?:do )?(?:have|got)|there(?:'s| is) (?:a|an|one)|nfite|dufite|ariko mfite|indi nzu|j'?ai (?:une?|d'autres?)|nous avons)\b/;

/** Another home a broker offers in the same breath as "taken": what the reply says of it. */
export interface OtherHome {
  text: string;
  price: number | null;
  bedrooms: number | null;
  place: string | null;
  furnished: boolean | null;
}

/**
 * "Taken, but I have another one in Gikondo, 2 bedrooms 200k" (broker …180, 11-2x: the line said "Okay,
 * thank you" and dropped it). `taken`: the home itself is gone, even when the reply goes on to offer
 * something — parseBrokerReply reads that as an offer, not a "taken". `other`: the offer, when the reply
 * names a place, a size or a rent beside "another / I have". Null when it only says taken.
 */
export function readTakenWithOther(text: string | null | undefined): { taken: boolean; other: OtherHome | null } {
  const raw = (text ?? "").trim();
  if (!raw) return { taken: false, other: null };
  const t = fold(raw).replace(/https?:\/\/\S+/g, " ").replace(/[ \t]+/g, " ");
  const bare = t.replace(/[^a-z ]/g, "").trim();
  const taken = !RESEND.test(t) && !FEE_TALK.test(t) && (GONE.test(bare) || GONE_ANYWHERE.test(t) || (NOT_FREE.test(t) && !MYSELF_AWAY.test(t)));
  if (!taken || !ANOTHER_RE.test(t)) return { taken, other: null };
  // What comes after the "taken" part is the other home: "but I have another one in Gikondo, 2 bedrooms 200k".
  const at = t.search(ANOTHER_RE);
  const r = parseBrokerReply(raw.slice(Math.max(0, at - 2)));
  if (r.price == null && r.bedrooms == null && r.place == null) return { taken, other: null };
  return { taken, other: { text: raw.slice(0, 300), price: r.price, bedrooms: r.bedrooms, place: r.place, furnished: r.furnished } };
}

/** Enough to show a tenant: a rent plus where or how big. */
export function isOffer(r: BrokerReply): boolean {
  return (r.price != null || r.priceUsd != null) && (r.place != null || r.bedrooms != null);
}

/**
 * The TikTok repost ask (scripts/crm/tiktok-post-pure.ts brokerAsk and
 * brokerPreviewAsk, in English, Kinyarwanda or French). It goes out from the
 * phone, never from the bot, so the inbox learns of it from the line itself.
 */
export function isRepostAsk(text: string | null | undefined): boolean {
  const t = (text ?? "").toLowerCase();
  // Every version ends by asking for a YES; the availability asks never do.
  return /tiktok/.test(t) && /\b(?:reply yes|musubize yego|r[ée]pondez oui|repost|republier|gushyira)\b/.test(t);
}

/**
 * A broker's answer to the repost ask: YES or NO when the reply opens with one
 * plainly, else null for a person to read. A YES is a permission to post their
 * videos, so anything hedged ("ok let me think", a question back) is not one.
 * "No problem" is a yes.
 */
export function repostAnswer(text: string | null | undefined): "YES" | "NO" | null {
  const raw = (text ?? "").toLowerCase();
  const t = raw
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return null;
  if (/^(?:no problem|no worries|no wahala)\b/.test(t) && !REPOST_HEDGE.test(raw)) return "YES";
  if (/^(?:no|non|nope|oya|ntabwo|not now|sorry no|i don'?t agree|we don'?t agree)\b/.test(t)) return "NO";
  if (REPOST_HEDGE.test(raw)) return null;
  if (/^(?:yes|yeah|yea|yep|yego|ego|oui|ok|okay|okey|sure|of course|go ahead|sawa|ni sawa|nibyo|ndabyemeye|turabyemeye|d'?accord|bien s[uû]r|you can|you may|it'?s ok|its ok|fine|alright|all right)\b/.test(t)) return "YES";
  return null;
}
const REPOST_HEDGE = /\?|\b(?:think|check|later|wait|first|tomorrow|discuss|consult|maybe|perhaps|how much|what do (?:i|we) get|commission\?|reka (?:ndebe|nzabanza)|ejo|nzakubwira|tuzabiganiraho)\b/;
