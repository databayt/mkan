/**
 * The weekly broker message — a DRAFT builder only (pure). Nothing here sends or schedules it: Abdout
 * decides when the weekly lane goes live (docs/engage.md). Numbers come from the week's counts and the score
 * (src/lib/trust/broker-score-pure.ts); no number is invented, and a broker with too little data is not told
 * a tier ("Not rated yet" and what makes one).
 *
 *   "You answered 8 of 10, 2 viewings. Silver. Answer within 1 h to reach Gold."
 */
import type { Lang } from "@/components/agent/language";
import { nextLever, scoreBroker, type BrokerStats, type Lever, type Tier } from "./broker-score-pure";

export interface WeekFacts {
  /** This week: asks sent to the broker, answered, and viewings held at their homes. */
  asked: number;
  answered: number;
  viewings: number;
}

const TIER_WORD: Record<Lang, Record<Tier, string>> = {
  en: { gold: "Gold", silver: "Silver", bronze: "Bronze" },
  rw: { gold: "Gold", silver: "Silver", bronze: "Bronze" },
  fr: { gold: "Or", silver: "Argent", bronze: "Bronze" },
  sw: { gold: "Dhahabu", silver: "Fedha", bronze: "Shaba" },
  ar: { gold: "ذهبي", silver: "فضي", bronze: "برونزي" },
};

const NEXT_TIER: Record<Tier, Tier | null> = { bronze: "silver", silver: "gold", gold: null };

const LEVER: Record<Lang, Record<Exclude<Lever, "none">, (to: string) => string>> = {
  en: {
    reply_faster: (to) => `Answer within 1 h to reach ${to}.`,
    answer_more: (to) => `Answer every ask, even "taken", to reach ${to}.`,
    mark_taken: (to) => `Tell us the moment a home is rented to reach ${to}.`,
  },
  rw: {
    reply_faster: (to) => `Subiza mu isaha imwe kugira ngo ugere kuri ${to}.`,
    answer_more: (to) => `Subiza buri kibazo, ndetse na "yafashwe", kugira ngo ugere kuri ${to}.`,
    mark_taken: (to) => `Tubwire ako kanya inzu ikodeshejwe kugira ngo ugere kuri ${to}.`,
  },
  fr: {
    reply_faster: (to) => `Répondez en 1 h pour atteindre ${to}.`,
    answer_more: (to) => `Répondez à chaque demande, même « loué », pour atteindre ${to}.`,
    mark_taken: (to) => `Dites-nous dès qu'un logement est loué pour atteindre ${to}.`,
  },
  sw: {
    reply_faster: (to) => `Jibu ndani ya saa 1 ili ufikie ${to}.`,
    answer_more: (to) => `Jibu kila ombi, hata "imechukuliwa", ili ufikie ${to}.`,
    mark_taken: (to) => `Tuambie mara nyumba inapopangishwa ili ufikie ${to}.`,
  },
  ar: {
    reply_faster: (to) => `ردّ خلال ساعة لتصل إلى ${to}.`,
    answer_more: (to) => `ردّ على كل طلب، حتى "تم تأجيره"، لتصل إلى ${to}.`,
    mark_taken: (to) => `أخبرنا فور تأجير البيت لتصل إلى ${to}.`,
  },
};

const HEAD: Record<Lang, (w: WeekFacts) => string> = {
  en: (w) => `You answered ${w.answered} of ${w.asked}, ${w.viewings} viewing${w.viewings === 1 ? "" : "s"}.`,
  rw: (w) => `Wasubije ${w.answered} muri ${w.asked}, kureba ${w.viewings}.`,
  fr: (w) => `Vous avez répondu à ${w.answered} demandes sur ${w.asked}, ${w.viewings} visite${w.viewings === 1 ? "" : "s"}.`,
  sw: (w) => `Ulijibu ${w.answered} kati ya ${w.asked}, ukaguzi ${w.viewings}.`,
  ar: (w) => `ردّيت على ${w.answered} من ${w.asked}، ${w.viewings} معاينة.`,
};

const TIER_LINE: Record<Lang, (t: string) => string> = {
  en: (t) => `${t}.`,
  rw: (t) => `${t}.`,
  fr: (t) => `Niveau ${t}.`,
  sw: (t) => `Kiwango: ${t}.`,
  ar: (t) => `المستوى: ${t}.`,
};

const GOLD: Record<Lang, string> = {
  en: "Your homes lead the list. Thank you.",
  rw: "Amazu yawe aza imbere. Murakoze.",
  fr: "Vos logements passent en premier. Merci.",
  sw: "Nyumba zako zinaongoza orodha. Asante.",
  ar: "بيوتك في مقدمة القائمة. شكراً.",
};

const UNRATED: Record<Lang, string> = {
  en: "Not rated yet: answer a few more asks and you get a tier.",
  rw: "Ntaragira urwego: subiza ibindi bibazo ubone urwego.",
  fr: "Pas encore de niveau : répondez à quelques demandes de plus.",
  sw: "Bado huna kiwango: jibu maombi machache zaidi upate kiwango.",
  ar: "لا مستوى بعد: ردّ على بضعة طلبات أخرى لتحصل على مستوى.",
};

/** The week's message for one broker, or null when there was nothing to say (no asks this week). */
export function weeklyBrokerMessage(lang: Lang, week: WeekFacts, stats: BrokerStats): string | null {
  if (week.asked <= 0) return null;
  const l: Lang = BODYLANGS.has(lang) ? lang : "en";
  const sc = scoreBroker(stats);
  const head = HEAD[l](week);
  if (!sc.tier) return `${head} ${UNRATED[l]}`;
  const tierLine = TIER_LINE[l](TIER_WORD[l][sc.tier]);
  if (sc.tier === "gold") return `${head} ${tierLine} ${GOLD[l]}`;
  const lever = nextLever(stats, sc);
  const to = NEXT_TIER[sc.tier]!;
  return lever === "none" ? `${head} ${tierLine}` : `${head} ${tierLine} ${LEVER[l][lever](TIER_WORD[l][to])}`;
}

const BODYLANGS = new Set<Lang>(["en", "rw", "fr", "sw", "ar"]);
