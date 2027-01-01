/**
 * The deal, in the words a tenant reads once a broker says a home is free —
 * available, what it costs to move in, what is still to confirm, what Mkan
 * covers, and what happens next — and the viewing times they answer with.
 * Pure, so the tests read exactly what goes out.
 *
 * The meeting is one visit at the home with three people: the tenant, the
 * broker, and the person from Mkan (MKAN_VIEWING_REP). If the tenant likes it,
 * the lease is written and signed there. Mkan pays the viewing fee from its
 * share of the broker's commission (Abdout, 2026-11-01), so the tenant never
 * pays to see a home. Every figure comes from the card's cost lines (cost.ts):
 * the ad's own terms when it stated them, Kigali's typical ones otherwise —
 * said as such, and confirmed at the viewing.
 *
 * "We'll ask" is kept by a person: the #mkan card for the viewing lists what
 * the tenant was shown as usual or unstated (termsToAsk), the person from Mkan
 * asks the broker while agreeing the time, and `pnpm deal:book --advance=3 …`
 * records the answers (parseTermFlags), which the tenant's confirmation then
 * restates (confirmedTermsLine).
 */
import { phrase } from "./phrasebook-pure";
import type { Lang } from "./language";
import { zoneLabel } from "@/lib/geo/kigali-zones";
import type { CostEstimate, CostLine } from "./cost";

export type DealLang = "en" | "ar" | "rw" | "fr";

/**
 * The wording in this file is en / ar / rw / fr (the DealLang functions below; the rest take a Lang and
 * have fr already). A Swahili chat reads English here for the lines not yet moved to
 * the phrasebook (the ones that are — viewing notices, reminders, follow-ups, the free-viewing line — speak all five).
 */
/** Free mode (the default, MKAN_VIEWING_MODE): the broker meets the tenant alone, so no line promises a Mkan person. */
const isFreeMode = (): boolean => process.env.MKAN_VIEWING_MODE?.trim().toLowerCase() !== "rep";

export const dealLang = (l: string | null | undefined): DealLang => (l === "ar" || l === "rw" || l === "fr" ? l : "en");

export const rwf = (n: number) => `RWF ${Math.round(n).toLocaleString("en-US")}`;
const KIGALI_MS = 2 * 3_600_000;

export interface DealFacts {
  title: string;
  /** The code the tenant can quote ("K5808"). */
  ref: string;
  cost: CostEstimate | null;
  /** Who from Mkan comes to the viewing. */
  rep: string;
  link: string;
  /** The day the tenant asked ("27 Oct"), when the broker's answer comes a day or more later (askedOnLabel). */
  askedOn?: string | null;
}

/**
 * What the broker confirmed to the person from Mkan, recorded at booking
 * (`pnpm deal:book --advance=3 …`). A term left out was not discussed.
 */
export interface BrokerTerms {
  /** RWF a month, when the broker's figure differs from the ad's. */
  rent?: number;
  monthsInAdvance?: number;
  /** 0 = no deposit. */
  depositMonths?: number;
  /** A fraction of one month's rent (0.1). */
  commissionPct?: number;
  noCommission?: boolean;
  /** RWF; Mkan pays it. */
  viewingFee?: number;
  waterIncluded?: boolean;
  electricityIncluded?: boolean;
  leaseMonths?: number;
  /** YYYY-MM-DD. */
  moveIn?: string;
}

const line = (cost: CostEstimate | null, key: CostLine["key"]) => cost?.lines.find((l) => l.key === key);
const months = (q: number | undefined, lang: Lang) => {
  const n = q ?? 0;
  if (lang === "fr") return n === 0.5 ? "un demi-mois" : n === 1 ? "1 mois" : `${n} mois`;
  if (lang === "sw") return n === 0.5 ? "nusu mwezi" : n === 1 ? "mwezi 1" : `miezi ${n}`;
  if (lang === "ar") return n === 0.5 ? "نصف شهر" : n === 1 ? "شهر" : n === 2 ? "شهران" : n >= 11 ? `${n} شهراً` : `${n} أشهر`;
  if (lang === "rw") return n === 0.5 ? "igice cy'ukwezi" : n === 1 ? "ukwezi kumwe" : `amezi ${n}`;
  return n === 0.5 ? "half a month" : n === 1 ? "1 month" : `${n} months`;
};

/** The sheet without its last line, "when can you come?": for a tenant who already named a time (deal.ts prepareDealSheet). */
export const stripTimeAsk = (sheet: string) => sheet.split("\n").slice(0, -1).join("\n");

/** The sheet itself, in the tenant's language; ends by asking when they can come. */
export function dealSheetMessage(f: DealFacts, lang: Lang): string {
  const c = f.cost;
  const rent = c?.headline ?? null;
  const advance = line(c, "rentInAdvance");
  const deposit = line(c, "deposit");
  const commission = line(c, "commission");
  const viewing = line(c, "viewingFee");
  const water = line(c, "water")?.status ?? "unknown";
  const power = line(c, "electricity")?.status ?? "unknown";
  const typical = [advance, deposit, commission].some((l) => l?.source === "typical");
  const total = c ? (c.totalHigh !== c.total ? `${rwf(c.total)}–${rwf(c.totalHigh)}` : rwf(c.total)) : null;
  // The viewing fee is Mkan's, never the tenant's: the move-in total leaves it out.
  const moveIn = c && viewing ? (c.totalHigh !== c.total ? `${rwf(c.total - viewing.amount)}–${rwf(c.totalHigh - viewing.amount)}` : rwf(c.total - viewing.amount)) : total;
  const pct = commission ? (commission.qtyHigh != null ? `${commission.qty}–${commission.qtyHigh}%` : `${commission.qty}%`) : null;

  if (lang === "ar") {
    const util = (s: string) => (s === "included" ? "ضمن الإيجار" : s === "separate" ? "على المستأجر" : "لم يذكرها الإعلان، سنسأل");
    return [
      f.askedOn ? `سألت عن «${f.title}» (${f.ref}) يوم ${f.askedOn}. خبر جيد: يقول الوسيط إنه ما زال متاحاً.` : `خبر جيد: يقول الوسيط إن «${f.title}» (${f.ref}) ما زال متاحاً.`,
      rent != null ? `الإيجار: ${rwf(rent)} في الشهر.` : null,
      moveIn ? `للانتقال: نحو ${moveIn}${advance ? ` — ${months(advance.qty, lang)} مقدماً` : ""}${deposit && deposit.qty ? ` و${months(deposit.qty, lang)} تأميناً` : ""}${typical ? " (المعتاد في كيغالي، يُؤكَّد في المعاينة)" : ""}.` : null,
      pct ? `عمولة الوسيط: ${pct} من إيجار شهر${commission?.source === "typical" ? " (المعتاد، تُؤكَّد في المعاينة)" : ""}.` : c ? `لا عمولة وسيط.` : null,
      isFreeMode() ? `المعاينة: مجانية لك.` : `المعاينة: مجانية لك، تدفعها مكان.`,
      `الماء: ${util(water)}. الكهرباء: ${util(power)}.`,
      isFreeMode() ? `الخطوة التالية: تلتقي الوسيط في المنزل. إن أعجبك توقّعان العقد في اليوم نفسه. أحضر هويتك.` : `الخطوة التالية: نلتقي في المنزل، أنت والوسيط و${f.rep} من مكان. إن أعجبك نكتب العقد ونوقّعه في اليوم نفسه. أحضر هويتك.`,
      `${f.askedOn ? "إن كنت ما زلت تبحث: " : ""}متى يناسبك أن تراه؟ أرسل اليوم والوقت، مثل «غداً 10 صباحاً».`,
    ]
      .filter(Boolean)
      .join("\n");
  }
  if (lang === "rw") {
    const util = (s: string) => (s === "included" ? "ari mu bukode" : s === "separate" ? "ntabwo ari mu bukode" : "itangazo ntiribivuga, tuzabaza");
    return [
      f.askedOn
        ? `Wabajije ibya "${f.title}" (${f.ref}) ku itariki ya ${f.askedOn}. Inkuru nziza: komisiyoneri avuga ko iracyahari.`
        : `Inkuru nziza: komisiyoneri avuga ko "${f.title}" (${f.ref}) iracyahari.`,
      rent != null ? `Ubukode: ${rwf(rent)} ku kwezi.` : null,
      moveIn ? `Kwimukira: hafi ${moveIn}${advance ? ` — ${months(advance.qty, lang)} mbere` : ""}${deposit && deposit.qty ? ` n'ingwate y'${months(deposit.qty, lang)}` : ""}${typical ? " (nk'uko bisanzwe i Kigali, bizemezwa mu gusura)" : ""}.` : null,
      pct ? `Komisiyo ya komisiyoneri: ${pct} y'ubukode bw'ukwezi kumwe${commission?.source === "typical" ? " (bisanzwe, bizemezwa mu gusura)" : ""}.` : c ? `Nta komisiyo ya komisiyoneri.` : null,
      isFreeMode() ? `Gusura: ni ubuntu kuri wowe.` : `Gusura: ni ubuntu kuri wowe, Mkan irabyishyura.`,
      `Amazi: ${util(water)}. Amashanyarazi: ${util(power)}.`,
      isFreeMode() ? `Ibikurikira: muhurira n'umukomisiyoneri ku nzu. Niba uyikunze, musinya amasezerano uwo munsi. Uzane indangamuntu.` : `Ibikurikira: duhurira ku nzu, wowe, komisiyoneri na ${f.rep} wo muri Mkan. Niba uyikunze, twandika amasezerano tukayasinya uwo munsi. Uzane indangamuntu.`,
      `${f.askedOn ? "Niba ugishaka inzu: ni" : "Ni"} ryari wayisura? Ohereza umunsi n'isaha, nka "ejo saa yine".`,
    ]
      .filter(Boolean)
      .join("\n");
  }
  if (lang === "fr") {
    const util = (s: string) => (s === "included" ? "incluse dans le loyer" : s === "separate" ? "à votre charge" : "pas dans l'annonce, nous demanderons");
    return [
      f.askedOn ? `Vous avez demandé « ${f.title} » (${f.ref}) le ${f.askedOn}. Bonne nouvelle : l'agent dit qu'il est toujours disponible.` : `Bonne nouvelle : l'agent dit que « ${f.title} » (${f.ref}) est toujours disponible.`,
      rent != null ? `Loyer : ${rwf(rent)} par mois.` : null,
      moveIn ? `Pour emménager : environ ${moveIn}${advance ? ` — ${months(advance.qty, lang)} d'avance` : ""}${deposit && deposit.qty ? ` + ${months(deposit.qty, lang)} de caution` : ""}${typical ? " (l'usage à Kigali, confirmé à la visite)" : ""}.` : null,
      pct ? `Commission de l'agent : ${pct} d'un mois de loyer${commission?.source === "typical" ? " (usuelle, confirmée à la visite)" : ""}.` : c ? `Pas de commission d'agent.` : null,
      isFreeMode() ? `Visite : gratuite pour vous.` : `Visite : gratuite pour vous, Mkan la prend en charge.`,
      `Eau : ${util(water)}. Électricité : ${util(power)}.`,
      isFreeMode() ? `Ensuite : vous retrouvez le courtier sur place. Si le logement vous plaît, vous signez le bail avec lui le jour même. Apportez votre pièce d'identité.` : `Ensuite : on se retrouve sur place, vous, l'agent et ${f.rep} de Mkan. Si le logement vous plaît, on rédige et signe le bail le jour même. Apportez votre pièce d'identité.`,
      `${f.askedOn ? "Si vous cherchez encore : quand" : "Quand"} pouvez-vous venir le voir ? Répondez avec un jour et une heure, par exemple « demain 10 h ».`,
    ]
      .filter(Boolean)
      .join("\n");
  }
  if (lang === "sw") {
    const util = (s: string) => (s === "included" ? "ipo kwenye kodi" : s === "separate" ? "unalipa wewe" : "haijaandikwa kwenye tangazo, tutauliza");
    return [
      f.askedOn ? `Uliuliza kuhusu "${f.title}" (${f.ref}) tarehe ${f.askedOn}. Habari njema: dalali anasema bado ipo.` : `Habari njema: dalali anasema "${f.title}" (${f.ref}) bado ipo.`,
      rent != null ? `Kodi: ${rwf(rent)} kwa mwezi.` : null,
      moveIn ? `Kuhamia: takriban ${moveIn}${advance ? ` — ${months(advance.qty, lang)} mbele` : ""}${deposit && deposit.qty ? ` + amana ya ${months(deposit.qty, lang)}` : ""}${typical ? " (kawaida Kigali, inathibitishwa wakati wa kuiona)" : ""}.` : null,
      pct ? `Kamisheni ya dalali: ${pct} ya kodi ya mwezi mmoja${commission?.source === "typical" ? " (ya kawaida, inathibitishwa wakati wa kuiona)" : ""}.` : c ? `Hakuna kamisheni ya dalali.` : null,
      isFreeMode() ? `Kuiona: ni bure kwako.` : `Kuiona: ni bure kwako, Mkan inalipia.`,
      `Maji: ${util(water)}. Umeme: ${util(power)}.`,
      isFreeMode() ? `Kinachofuata: unakutana na dalali kwenye nyumba. Ukiipenda, mnasaini mkataba siku hiyo hiyo. Leta kitambulisho chako.` : `Kinachofuata: tunakutana kwenye nyumba, wewe, dalali na ${f.rep} wa Mkan. Ukiipenda, tunaandika na kusaini mkataba siku hiyo hiyo. Leta kitambulisho chako.`,
      `${f.askedOn ? "Ukiwa bado unatafuta: lini" : "Lini"} unaweza kuja kuiona? Jibu kwa siku na saa, kama "kesho saa nne".`,
    ]
      .filter(Boolean)
      .join("\n");
  }
  const util = (s: string) => (s === "included" ? "included in the rent" : s === "separate" ? "paid by you" : "not in the ad, we'll ask");
  return [
    f.askedOn
      ? `You asked about "${f.title}" (${f.ref}) on ${f.askedOn}. Good news: the broker says it's still available.`
      : `Good news: the broker says "${f.title}" (${f.ref}) is still available.`,
    rent != null ? `Rent: ${rwf(rent)} a month.` : null,
    moveIn
      ? `To move in: about ${moveIn}${advance ? ` — ${months(advance.qty, lang)} up front` : ""}${deposit && deposit.qty ? ` + ${months(deposit.qty, lang)} deposit` : ""}${typical ? " (what's usual in Kigali, confirmed at the viewing)" : ""}.`
      : null,
    pct ? `Broker's commission: ${pct} of a month's rent${commission?.source === "typical" ? " (usual, confirmed at the viewing)" : ""}.` : c ? `No broker's commission.` : null,
    isFreeMode() ? `Viewing: free for you.` : `Viewing: free for you. Mkan covers it.`,
    `Water: ${util(water)}. Electricity: ${util(power)}.`,
    isFreeMode() ? `Next: you meet the broker at the house. If you like it, you sign the lease with them the same day. Bring your ID.` : `Next: we meet at the house, you, the broker and ${f.rep} from Mkan. If you like it, we write and sign the lease the same day. Bring your ID.`,
    `${f.askedOn ? "If you're still looking: when" : "When"} can you come to see it? Reply with a day and time, like "tomorrow 10am".`,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * The deal sheet's closing line when the line already has two times for the tenant (2026-11-29: a yes used to end
 * "tell me a day and time", the tenant answered a day later or never, 0 of 7 booked). The first time is the one a
 * bare "yes" takes (viewing-loop.ts acceptInner); anything else they type is read as a time.
 */
export function dealSlotsAskLine(lang: Lang, labels: readonly string[], rep: string): string {
  const [a, b] = labels;
  if (!a) return "";
  const free = isFreeMode();
  if (lang === "fr") return (b ? `${a} ou ${b}, lequel vous convient ? Répondez oui pour le premier, ou écrivez l'heure que vous préférez.` : `${a}, ça vous convient ? Répondez oui, ou écrivez l'heure que vous préférez.`) + (free ? "" : ` ${rep}, de Mkan, vient avec vous.`);
  if (lang === "sw") return (b ? `Ipi inakufaa: ${a} au ${b}? Jibu ndiyo kwa ya kwanza, au andika wakati unaopendelea.` : `${a} inakufaa? Jibu ndiyo, au andika wakati unaopendelea.`) + (free ? "" : ` ${rep} wa Mkan anakuja nawe.`);
  if (lang === "ar") return (b ? `أي موعد يناسبك: ${a} أم ${b}؟ أرسل «نعم» للأول، أو اكتب الوقت الذي تفضله.` : `هل يناسبك ${a}؟ أرسل «نعم»، أو اكتب الوقت الذي تفضله.`) + (free ? "" : ` يأتي معك ${rep} من مكان.`);
  if (lang === "rw") return (b ? `Ni uwuhe ukubereye: ${a} cyangwa ${b}? Subiza yego niba ari icya mbere, cyangwa wandike igihe ushaka.` : `${a} byakubera byiza? Subiza yego, cyangwa wandike igihe ushaka.`) + (free ? "" : ` ${rep} wo muri Mkan azazana nawe.`);
  return (b ? `Which suits you: ${a} or ${b}? Say yes for the first, or tell me the time you prefer.` : `Does ${a} suit you? Say yes, or tell me the time you prefer.`) + (free ? "" : ` ${rep} from Mkan comes with you.`);
}

/**
 * What the tenant is told when they ask about money the ad does not state (advance months, deposit, commission,
 * water, electricity): the Kigali norm, stated as a norm, with the broker confirming it (2026-11-29: "the ad doesn't
 * say, confirm at the viewing" read as evasive). Lines for the model to say in the tenant's language; every figure is
 * the cost estimate's own (cost.ts KIGALI_LONG_TERMS), never invented.
 */
export function moneyNorms(cost: CostEstimate | null): { advance: string; deposit: string; commission: string; water: string; electricity: string; say: string } | null {
  if (!cost || cost.period !== "month") return null;
  const advance = line(cost, "rentInAdvance");
  const deposit = line(cost, "deposit");
  const commission = line(cost, "commission");
  const util = (key: "water" | "electricity") => {
    const st = line(cost, key)?.status ?? "unknown";
    return st === "included" ? "included in the rent (the ad says so)" : st === "separate" ? "paid by the tenant on top of the rent (the ad says so)" : "the ad does not say; in Kigali it is usually the tenant's own meter or a share, and the broker confirms";
  };
  const tag = (l: CostLine | undefined) => (l?.source === "typical" ? "usual in Kigali, the broker confirms" : "from the ad");
  const pct = commission ? (commission.qtyHigh != null ? `${commission.qty}–${commission.qtyHigh}%` : `${commission.qty}%`) : null;
  return {
    advance: advance ? `${months(advance.qty, "en")} of rent up front (${tag(advance)})` : "not known",
    deposit: deposit ? `${months(deposit.qty, "en")} deposit (${tag(deposit)})` : "not known",
    commission: pct ? `the broker's commission is ${pct} of one month's rent (${tag(commission)})` : "no broker commission",
    water: util("water"),
    electricity: util("electricity"),
    say: "State the figure as the usual Kigali norm and say the broker confirms it at the viewing. Never answer 'the ad does not say' to a money question.",
  };
}

const DAY_MS = 86_400_000;
/** Kigali wall-clock parts of a UTC instant. */
const kigali = (d: Date) => {
  const k = new Date(d.getTime() + KIGALI_MS);
  return { y: k.getUTCFullYear(), m: k.getUTCMonth(), d: k.getUTCDate(), wd: k.getUTCDay(), h: k.getUTCHours() };
};
/** The UTC instant of a Kigali wall-clock time. */
const atKigali = (y: number, m: number, d: number, h: number, min: number) => new Date(Date.UTC(y, m, d, h, min) - KIGALI_MS);

/**
 * A broker's answer that reaches a tenant who last wrote longer ago than this names the day they
 * asked (2026-11-08): a yes on 11-06 went to a 10-27 chat as a fresh "Good news".
 */
export const LATE_ANSWER_MS = 24 * 3_600_000;
const MONTH_NAMES: Record<Lang, string[]> = {
  fr: ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."],
  sw: ["Jan", "Feb", "Mac", "Apr", "Mei", "Jun", "Jul", "Ago", "Sep", "Okt", "Nov", "Des"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  ar: ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"],
  rw: ["Mutarama", "Gashyantare", "Werurwe", "Mata", "Gicurasi", "Kamena", "Nyakanga", "Kanama", "Nzeri", "Ukwakira", "Ugushyingo", "Ukuboza"],
};

/** "27 Oct" (the Kigali day) when the tenant last wrote more than LATE_ANSWER_MS ago; null when the answer is not late. */
export function askedOnLabel(lastTenantAt: Date | null | undefined, now: Date, lang: Lang): string | null {
  if (!lastTenantAt || Number.isNaN(lastTenantAt.getTime()) || now.getTime() - lastTenantAt.getTime() <= LATE_ANSWER_MS) return null;
  const k = kigali(lastTenantAt);
  return `${k.d} ${MONTH_NAMES[lang][k.m]}`;
}

/**
 * A weekday in the languages tenants write. `\b` only works beside Latin letters, so the Arabic names are matched
 * without it (2027-01-01: "السبت 10 صباحا" read as tomorrow at 10). A day right after مش / ليس / غير / لا is turned down.
 */
const weekdayRe = (latin: string, arabic: string) => new RegExp(`\\b(?:${latin})\\b|(?<!(?:مش|ليس|غير|لا)\\s(?:يوم\\s)?)(?:${arabic})(?![\\u0621-\\u064A])`, "i");
const WEEKDAYS: [RegExp, number][] = [
  [weekdayRe("sun(?:day)?|ku cyumweru|dimanche|jumapili", "الأحد|الاحد"), 0],
  [weekdayRe("mon(?:day)?|ku ?wa mbere|lundi|jumatatu", "الاثنين|الإثنين"), 1],
  [weekdayRe("tue(?:s|sday)?|ku ?wa kabiri|mardi|jumanne", "الثلاثاء"), 2],
  [weekdayRe("wed(?:nesday)?|ku ?wa gatatu|mercredi|jumatano", "الأربعاء|الاربعاء"), 3],
  [weekdayRe("thu(?:rs|rsday)?|ku ?wa kane|jeudi|alhamisi", "الخميس"), 4],
  [weekdayRe("fri(?:day)?|ku ?wa gatanu|vendredi|ijumaa", "الجمعة"), 5],
  [weekdayRe("sat(?:urday)?|ku ?wa gatandatu|samedi|jumamosi", "السبت"), 6],
];

/** Kinyarwanda / Swahili count the hours from 06:00: "saa yine" (4) is 10:00. */
const SAA: Record<string, number> = { imwe: 1, moja: 1, kabiri: 2, mbili: 2, gatatu: 3, tatu: 3, yine: 4, nne: 4, tanu: 5, gatanu: 5, tano: 5, sita: 6, gatandatu: 6, saba: 7, karindwi: 7, munani: 8, nane: 8, cyenda: 9, tisa: 9, icumi: 10, kumi: 10 };

export type ViewingTime = { at: Date } | { day: Date; needTime: true };

// The same for the Swahili, Kinyarwanda and Arabic day names, which the two lists above don't hold and `\b` can't bound.
const OTHER_DAY = "(?:jumamosi|jumapili|jumatatu|jumanne|jumatano|alhamisi|ijumaa|ku ?wa (?:mbere|kabiri|gatatu|kane|gatanu|gatandatu)|ku cyumweru|الأحد|الاحد|الاثنين|الإثنين|الثلاثاء|الأربعاء|الاربعاء|الخميس|الجمعة|السبت)";
const OTHER_REFUSED = "(?:siwezi|sitaweza|sinzaboneka|sinshobora|(?<![a-z])si(?= jumamosi| jumapili| jumatatu| jumanne| jumatano| alhamisi| ijumaa)|(?:ما|لا|لن) ?(?:ب|ح)?(?:أقدر|اقدر|قدر|أستطيع|استطيع|يمكن(?:ني)?)|مشغول)";
const OTHER_REFUSED_DAY = new RegExp(`${OTHER_REFUSED}[^,.;!?،\\n]{0,25}?${OTHER_DAY}|${OTHER_DAY}[^,.;!?،\\n\\d]{0,14}${OTHER_REFUSED}`, "gi");

/**
 * A viewing time in a tenant's words — "tomorrow 10am", "Tuesday at 3",
 * "today after 4pm", "ejo saa yine", "غداً 10 صباحاً" — as a Kigali time
 * between 07:00 and 19:00 that has not passed. A day with no time asks for one;
 * anything else is not a time (null).
 */
const DAY_WORD = "(?:day after tomorrow|tomorrow|tmrw|tomorow|tommorow|today|tonight|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|demain|aujourd'hui|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|ejobundi|ejo)";
const REFUSED = "(?:can'?t(?! wait)|cannot|can not|won'?t|not|unable|busy|rest(?:ing)?|unavailable|travell?ing|sinzaboneka|sinshobora|pas|impossible)";
/** "I can't tomorrow", "tomorrow is not possible": a day turned down is never the day to book. */
const REFUSED_DAY = new RegExp(`(?<!why )\\b${REFUSED}\\b[^,.;!?\\n]{0,25}?\\b${DAY_WORD}\\b|\\b${DAY_WORD}\\b[^,.;!?\\n\\d]{0,14}\\b${REFUSED}\\b|\\b${DAY_WORD}\\b[^,.;!?\\n]{0,20}\\b(?:is not|isn'?t|is impossible|won'?t|doesn'?t|does not)\\b`, "gi");

export function readViewingTime(said: string, now: Date): ViewingTime | null {
  const plain = said.replace(/[’`´]/g, "'");
  const text = plain.replace(REFUSED_DAY, " ; ").replace(OTHER_REFUSED_DAY, " ; ");
  // Only the refused day was named: the hour beside it belongs to nothing.
  if (text !== plain && !new RegExp(`\\b${DAY_WORD}\\b`, "i").test(text) && !WEEKDAYS.some(([re]) => re.test(text)) && !MONTH_RE.test(text)) return null;
  // "Tuesday 9:00 would work but preferably tonight", "today at 5pm or tomorrow at 9": each half is read alone and the
  // first that names its own day and hour wins — a word of one half never moves the hour of the other (2026-12-07).
  const parts = text.split(/\b(?:or|but|otherwise|preferably|cyangwa|ou bien|ou|lakini)\b|[;\n]|\sأو\s/i).filter((s) => s.trim());
  if (parts.length > 1) {
    for (const part of parts) {
      const r = readOneTime(part, now, true);
      if (r && "at" in r) return r;
    }
  }
  return readOneTime(text, now, false);
}

const MONTH_RE = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** One day and hour. `strict`: only when the words name both. */
function readOneTime(text: string, now: Date, strict: boolean): ViewingTime | null {
  let t = text.toLowerCase().replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660));
  const today = kigali(now);
  let offset: number | null = null;
  let weekday = false;
  // "Tue 8 Dec, 09:00": the date is the day, and its number is never the hour.
  const date = t.match(MONTH_RE);
  if (date) {
    const month = MONTHS.indexOf(date[2]!.slice(0, 3));
    const start = atKigali(today.y, today.m, today.d, 0, 0).getTime();
    const day = atKigali(today.y + (month < today.m - 6 ? 1 : 0), month, Number(date[1]), 0, 0).getTime();
    const days = Math.round((day - start) / DAY_MS);
    if (days < 0) return null;
    offset = days;
    t = t.replace(MONTH_RE, " ");
  } else if (/\b(?:day after tomorrow|after tomorrow|ejobundi)\b|بعد بكرة|بعد غد/.test(t)) offset = 2;
  else if (/\b(?:tomorrow|tmrw|tomorow|tommorow|ejo|bukeye)\b|غدا|غداً|بكرة|بكره/.test(t)) offset = 1;
  else if (/\b(?:today|tonight|this (?:morning|afternoon|evening)|uyu munsi)\b|اليوم/.test(t)) offset = 0;
  else {
    for (const [re, wd] of WEEKDAYS) {
      if (re.test(t)) {
        offset = (wd - today.wd + 7) % 7;
        weekday = true;
        break;
      }
    }
  }

  let hour: number | null = null;
  let minute = 0;
  const saa = t.match(/\bsaa\s+(\d{1,2}|[a-z]+)\b/);
  const clocks = [...t.matchAll(/\b(\d{1,2})(?:[:.h;](\d{2}))?\s*(am|pm|a\.m\.?|p\.m\.?)?(?![\d,])/g)];
  // A written hour ("09:00", "3pm") beats a loose number beside it ("the 2 bedroom, at 3pm").
  const clock = clocks.find((m) => m[3] || m[2]) ?? clocks[0] ?? null;
  if (saa) {
    const n = Number(saa[1]) || SAA[saa[1]!] || 0;
    if (n >= 1 && n <= 12) hour = n + 6;
  } else if (clock && (clock[3] || clock[2] || /\b(?:at|after|around|by|from|ku|saa)\s+\d/.test(t) || /صباح|مساء|الساعة|ظهر/.test(t) || offset != null)) {
    const n = Number(clock[1]);
    const mer = clock[3]?.[0];
    if (n >= 1 && n <= 12) {
      hour = mer === "p" || /مساء|العصر/.test(t) ? (n % 12) + 12 : mer === "a" || /صباح/.test(t) ? n % 12 : n <= 6 ? n + 12 : n;
      minute = clock[2] ? Math.min(59, Number(clock[2])) : 0;
    } else if (n >= 13 && n <= 23) {
      hour = n;
      minute = clock[2] ? Math.min(59, Number(clock[2])) : 0;
    }
  } else if (/\bmorning\b|صباح|mu gitondo/.test(t)) hour = 10;
  else if (/\bnoon\b|ظهر/.test(t)) hour = 12;
  else if (/\bafternoon\b|عصر|nyuma ya saa sita/.test(t)) hour = 14;
  else if (/\bevening\b|مساء|nimugoroba/.test(t)) hour = 17;

  if (offset == null && hour == null) return null;
  if (strict && (offset == null || hour == null)) return null;
  if (hour != null && (hour < 7 || hour > 19)) return null;
  const base = new Date(atKigali(today.y, today.m, today.d, 0, 0).getTime() + (offset ?? 0) * DAY_MS);
  const b = kigali(base);
  if (hour == null) return { day: base, needTime: true };
  let at = atKigali(b.y, b.m, b.d, hour, minute);
  // "at 3" with no day, already past today, means tomorrow; "Monday 10am" said on a Monday afternoon is next Monday. "Today"
  // or "tonight" with an hour that has gone is asked about, never moved a week on (2026-12-07: a booking landed a week late).
  if (at.getTime() <= now.getTime()) {
    if (offset === 0 && !weekday) return strict ? null : { day: base, needTime: true };
    at = new Date(at.getTime() + (weekday ? 7 : 1) * DAY_MS);
  }
  return { at };
}

const WD = {
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  ar: ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
  rw: ["Cyumweru", "Mbere", "Kabiri", "Gatatu", "Kane", "Gatanu", "Gatandatu"],
  fr: ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"],
  sw: ["Jumapili", "Jumatatu", "Jumanne", "Jumatano", "Alhamisi", "Ijumaa", "Jumamosi"],
};
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MO_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const MO_SW = ["Januari", "Februari", "Machi", "Aprili", "Mei", "Juni", "Julai", "Agosti", "Septemba", "Oktoba", "Novemba", "Desemba"];

/** "Tue 4 Nov, 10:00" in Kigali time; French "mardi 4 novembre à 10:00", Swahili "Jumanne 4 Novemba, 10:00". */
export function viewingLabel(at: Date, lang: DealLang | "fr" | "sw"): string {
  const k = new Date(at.getTime() + KIGALI_MS);
  const hm = `${String(k.getUTCHours()).padStart(2, "0")}:${String(k.getUTCMinutes()).padStart(2, "0")}`;
  const day = `${WD[lang][k.getUTCDay()]} ${k.getUTCDate()}`;
  if (lang === "fr") return `${day} ${MO_FR[k.getUTCMonth()]} à ${hm}`;
  if (lang === "sw") return `${day} ${MO_SW[k.getUTCMonth()]}, ${hm}`;
  return `${day} ${MO[k.getUTCMonth()]}, ${hm}`;
}

/**
 * The tenant named a time: the broker is asked to confirm it, and the tenant hears back here. It used to
 * end "and {rep} will message you here" — a person who, until 2026-11-14, had to phone the broker first.
 */
export function viewingProposedMessage(lang: Lang, label: string): string {
  if (lang === "fr") return `C'est noté : ${label}. Je le confirme avec l'agent maintenant, et je vous écris ici dès qu'il répond.`;
  if (lang === "sw") return `Sawa: ${label}. Nalithibitisha na dalali sasa, nitakuandikia hapa akijibu.`;
  if (lang === "ar") return `تمام: ${label}. أتأكد من الموعد مع الوسيط الآن، وسأراسلك هنا فور رده.`;
  if (lang === "rw") return `Yego: ${label}. Ndimo kubyemeza na komisiyoneri, nzakwandikira hano akimara gusubiza.`;
  return `Got it: ${label}. I'm confirming it with the broker now, and I'll message you here as soon as they answer.`;
}

/** A day with no time. */
export function askTimeMessage(lang: Lang): string {
  if (lang === "fr") return `À quelle heure ? Par exemple « 10 h » ou « 15 h ».`;
  if (lang === "sw") return `Saa ngapi? Kwa mfano "saa nne" au "saa tisa".`;
  if (lang === "ar") return `وفي أي ساعة؟ مثلاً «10 صباحاً» أو «3 عصراً».`;
  if (lang === "rw") return `Ni saa ngahe? Nka "saa yine" cyangwa "saa cyenda".`;
  return `What time works? For example "10am" or "3pm".`;
}

/**
 * What the person from Mkan asks the broker while agreeing the time, for the
 * #mkan card: every term the tenant was shown as usual or not stated (with what
 * they were told), and what no ad states. Empty cost = ask everything.
 */
export function termsToAsk(cost: CostEstimate | null): string[] {
  if (!cost) return ["rent", "months up front", "deposit", "commission", "water", "electricity", "lease length", "move-in date"];
  const usual = (key: CostLine["key"], what: string, told: (l: CostLine) => string) => {
    const l = line(cost, key);
    return l?.source === "typical" ? `${what} (we said ${told(l)}, the usual)` : null;
  };
  const utility = (key: "water" | "electricity") => ((line(cost, key)?.status ?? "unknown") === "unknown" ? `${key} in the rent?` : null);
  const fee = line(cost, "viewingFee");
  return [
    usual("rentInAdvance", "months up front", (l) => months(l.qty, "en")),
    usual("deposit", "deposit", (l) => months(l.qty, "en")),
    usual("commission", "commission", (l) => (l.qtyHigh != null ? `${l.qty}–${l.qtyHigh}%` : `${l.qty}%`)),
    utility("water"),
    utility("electricity"),
    "lease length",
    "move-in date",
    fee?.source === "typical" ? "viewing fee (Mkan pays it)" : null,
  ].filter((s): s is string => !!s);
}

/**
 * `pnpm deal:book` flags → what the broker confirmed. --advance=3 and --deposit=1 are
 * months (--deposit=0.5 or half; 0 = none); --commission=10 is a percent of one month's
 * rent (0 or none = no commission); --rent and --fee are RWF; --water / --power =
 * yes (in the rent) or no (paid separately); --lease=12 months; --move-in=YYYY-MM-DD.
 */
export function parseTermFlags(get: (name: string) => string | undefined): BrokerTerms {
  const t: BrokerTerms = {};
  const num = (name: string, min: number, max: number): number | undefined => {
    const raw = get(name)?.trim();
    if (!raw) return undefined;
    const n = Number(raw.replace(/[,_\s]/g, "").replace(/%$/, ""));
    if (!Number.isFinite(n) || n < min || n > max) throw new Error(`--${name}=${raw}: expected a number from ${min} to ${max}`);
    return n;
  };
  const yesNo = (name: string): boolean | undefined => {
    const raw = get(name)?.trim().toLowerCase();
    if (!raw) return undefined;
    if (/^(y|yes|true|included|in)$/.test(raw)) return true;
    if (/^(n|no|false|separate|out)$/.test(raw)) return false;
    throw new Error(`--${name}=${raw}: say yes (in the rent) or no (paid separately)`);
  };
  const rent = num("rent", 1_000, 100_000_000);
  if (rent != null) t.rent = Math.round(rent);
  const advance = num("advance", 1, 12);
  if (advance != null) t.monthsInAdvance = advance;
  const deposit = get("deposit")?.trim().toLowerCase() === "half" ? 0.5 : num("deposit", 0, 12);
  if (deposit != null) t.depositMonths = deposit;
  const commission = get("commission")?.trim().toLowerCase();
  if (commission === "none" || commission === "no") {
    t.noCommission = true;
    t.commissionPct = 0;
  } else {
    const pct = num("commission", 0, 100);
    if (pct != null) {
      t.commissionPct = pct / 100;
      if (pct === 0) t.noCommission = true;
    }
  }
  const fee = num("fee", 0, 1_000_000);
  if (fee != null) t.viewingFee = Math.round(fee);
  const water = yesNo("water");
  if (water != null) t.waterIncluded = water;
  const power = yesNo("power");
  if (power != null) t.electricityIncluded = power;
  const lease = num("lease", 1, 120);
  if (lease != null) t.leaseMonths = lease;
  const moveIn = get("move-in")?.trim();
  if (moveIn) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(moveIn) || Number.isNaN(Date.parse(moveIn))) throw new Error(`--move-in=${moveIn}: expected YYYY-MM-DD`);
    t.moveIn = moveIn;
  }
  return t;
}

// ── Mkan's share: how the business gets paid ──────────────────────────────────
// Mkan brings the tenant; the broker who signs the lease pays Mkan a share of their commission, or
// a flat amount, agreed with that broker (Broker.sharePct / shareFlatRwf). Until 2026-11-07 nothing
// asked for it, computed it or refused a deal without it: 0 of 238 brokers had terms on record.

/** Mkan's share as agreed with a broker: part of their commission, or a flat amount per lease. */
export interface ShareAgreement {
  /** A fraction of the broker's commission (0.5). */
  pct?: number | null;
  /** RWF per signed lease. */
  flatRwf?: number | null;
}

/**
 * `--share-pct=50` (percent of the broker's commission), `--share-rwf=30000` (flat RWF per lease),
 * or `--no-share` (go on without one, on purpose). Null when none was given.
 */
export function parseShareFlags(get: (name: string) => string | undefined, has: (flag: string) => boolean): (ShareAgreement & { none?: boolean }) | null {
  const pctRaw = get("share-pct")?.trim();
  const rwfRaw = get("share-rwf")?.trim();
  const none = has("no-share");
  if ((pctRaw || rwfRaw) && none) throw new Error("--no-share together with a share: pick one");
  if (pctRaw && rwfRaw) throw new Error("--share-pct or --share-rwf, not both");
  if (none) return { none: true };
  if (pctRaw) {
    const n = Number(pctRaw.replace(/%$/, ""));
    if (!Number.isFinite(n) || n <= 0 || n > 100) throw new Error(`--share-pct=${pctRaw}: expected a percent of the broker's commission, above 0 and up to 100`);
    return { pct: n / 100 };
  }
  if (rwfRaw) {
    const n = Number(rwfRaw.replace(/[,_\s]/g, ""));
    if (!Number.isFinite(n) || n < 1 || n > 100_000_000) throw new Error(`--share-rwf=${rwfRaw}: expected RWF from 1 to 100,000,000`);
    return { flatRwf: Math.round(n) };
  }
  return null;
}

/** What Mkan earns on a signed lease: the flat amount, else its part of the commission; null without either. */
export function expectedShare(commission: number | null | undefined, a: ShareAgreement | null | undefined): number | null {
  if (a?.flatRwf != null && a.flatRwf > 0) return Math.round(a.flatRwf);
  if (a?.pct != null && a.pct > 0 && commission != null && commission > 0) return Math.round(commission * a.pct);
  return null;
}

/** The agreement as a #mkan card says it: "50% of the commission", "RWF 30,000 a lease". */
export function shareLabel(a: ShareAgreement | null | undefined): string | null {
  if (a?.flatRwf != null && a.flatRwf > 0) return `${rwf(a.flatRwf)} a lease`;
  if (a?.pct != null && a.pct > 0) return `${Math.round(a.pct * 1000) / 10}% of the commission`;
  return null;
}

/** One line for #mkan: what the deal earns Mkan once signed, net of the viewing fee Mkan pays. */
export function unitEconomicsLine(v: { share: number | null; commission: number | null; agreement: ShareAgreement | null; viewingFee: number | null }): string {
  const fee = v.viewingFee ?? 0;
  // Agreed as a part of the commission, but the commission is not known yet: price it, don't cry "none".
  if ((v.share == null || v.share <= 0) && v.agreement?.pct && !(v.commission != null && v.commission > 0)) {
    return `💵 Mkan's share: ${shareLabel(v.agreement)} — the commission is not on record yet: add \`--commission=<% of one month's rent>\` when booking, or \`--share=<RWF>\` when it signs.`;
  }
  if (v.share == null || v.share <= 0) {
    return `⚠ No share for Mkan on record: this deal ${fee > 0 ? `costs Mkan ${rwf(fee)} (the viewing fee) and ` : ""}earns nothing. Agree Mkan's share with the broker before the viewing (\`pnpm deal:terms\`).`;
  }
  const basis = v.agreement?.flatRwf ? " (flat, as agreed)" : v.agreement?.pct && v.commission ? ` (${shareLabel(v.agreement)} of ${rwf(v.commission)})` : "";
  if (fee <= 0) return `💵 If it signs: Mkan ≈ ${rwf(v.share)}${basis}`;
  const net = v.share - fee;
  return `💵 If it signs: Mkan ≈ ${rwf(v.share)}${basis} − ${rwf(fee)} viewing fee = ≈ ${rwf(net)}${net <= 0 ? " ⚠ the viewing fee is more than Mkan's share" : ""}`;
}

/** The WhatsApp a person from Mkan sends the broker once the lease is signed (it never goes by itself). */
export function invoiceDraft(v: { broker: string | null; amount: number; ref: string; title: string; payout: string | null }): string {
  return `Hello${v.broker ? ` ${v.broker}` : ""}, thank you for the lease on ${v.title} (${v.ref}). As agreed, Mkan's share is ${rwf(v.amount)}.${v.payout ? ` Please send it to ${v.payout}.` : ""} Murakoze!`;
}

export type DealStatusWord = "viewed" | "signed" | "paid" | "lost";

/** The exact `pnpm deal:status` line a #mkan card prints; parseStatusArgs reads it back. */
export function dealCommand(id: string, status: DealStatusWord, extra = ""): string {
  return `pnpm deal:status --deal=${id} --status=${status}${extra ? ` ${extra}` : ""}`;
}

/**
 * `pnpm deal:status` arguments after the command: the flags (--deal= --status= [--share=] [--no-share]
 * [--note=]), or the short `<deal id> SIGNED` an older card printed.
 */
export function parseStatusArgs(args: string[]): { id: string | null; status: string | null; share: number | null; noShare: boolean; note: string | null } {
  const flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const positional = args.filter((a) => !a.startsWith("--"));
  const id = flag("deal") ?? positional[0] ?? null;
  const status = (flag("status") ?? positional[1] ?? "").toUpperCase() || null;
  const raw = flag("share")?.trim();
  let share: number | null = null;
  if (raw) {
    const n = Number(raw.replace(/[,_\s]/g, ""));
    if (!Number.isFinite(n) || n <= 0 || n > 100_000_000) throw new Error(`--share=${raw}: expected the RWF the broker owes Mkan`);
    share = Math.round(n);
  }
  return { id, status, share, noShare: args.includes("--no-share"), note: flag("note") ?? null };
}

/**
 * The share a deal closes with: the amount given now, else the one booked, else the broker's agreement
 * on the commission. A signed or paid deal with no share is refused unless `--no-share` says so — the
 * business is that share; a deal that closes without one is a choice, not an accident.
 */
export function shareForStatus(
  status: "VIEWED" | "SIGNED" | "PAID" | "LOST",
  v: { given: number | null; booked: number | null; commission: number | null; agreement: ShareAgreement | null; noShare: boolean },
): number | null {
  const share = v.given ?? v.booked ?? expectedShare(v.commission, v.agreement);
  if ((status === "SIGNED" || status === "PAID") && !(share != null && share > 0) && !v.noShare) {
    throw new Error("no share for Mkan on this deal — pass --share=<RWF the broker owes Mkan>, or --no-share to close it without one");
  }
  return share != null && share > 0 ? share : null;
}

/** "15 Nov" from "2026-11-15". */
const dayMonth = (iso: string) => {
  const m = iso.match(/^\d{4}-(\d{2})-(\d{2})$/);
  return m ? `${Number(m[2])} ${MO[Number(m[1]) - 1]}` : iso;
};
const pctOf = (p: number) => `${Math.round(p * 1000) / 10}%`;
const rwfRange = (r: [number, number]) => (r[1] !== r[0] ? `${rwf(r[0])}–${rwf(r[1])}` : rwf(r[0]));

/**
 * The deal as the broker confirmed it, for the tenant's booking confirmation:
 * only what was said, in the tenant's language; null when nothing was.
 * `moveIn` is what moving in costs on those terms (the viewing fee is Mkan's).
 */
export function confirmedTermsLine(lang: ConfirmLang, t: BrokerTerms, moveIn: [number, number] | null): string | null {
  const free = t.noCommission === true || t.commissionPct === 0;
  const total = moveIn ? rwfRange(moveIn) : null;
  if (lang === "fr") {
    const mois = (q: number) => (q === 0.5 ? "un demi-mois" : q === 1 ? "1 mois" : `${q} mois`);
    const util = (v: boolean) => (v ? "inclus" : "à votre charge");
    const parts = [
      t.rent != null ? `loyer ${rwf(t.rent)} par mois` : null,
      t.monthsInAdvance != null ? `${mois(t.monthsInAdvance)} d'avance` : null,
      t.depositMonths != null ? (t.depositMonths === 0 ? "pas de caution" : `caution de ${mois(t.depositMonths)}`) : null,
      free ? "pas de commission du courtier" : t.commissionPct != null ? `commission du courtier : ${pctOf(t.commissionPct)} d'un mois de loyer` : null,
      t.waterIncluded != null ? `eau ${util(t.waterIncluded)}` : null,
      t.electricityIncluded != null ? `électricité ${util(t.electricityIncluded)}` : null,
      t.leaseMonths != null ? `bail de ${mois(t.leaseMonths)}` : null,
      t.moveIn ? `emménagement à partir du ${t.moveIn.slice(8, 10).replace(/^0/, "")} ${MO_FR[Number(t.moveIn.slice(5, 7)) - 1]}` : null,
    ].filter(Boolean);
    if (!parts.length) return null;
    return `Confirmé par le courtier : ${parts.join(", ")}.${total ? ` Pour emménager : ${total}.` : ""}`;
  }
  if (lang === "sw") {
    const miezi = (q: number) => (q === 0.5 ? "nusu mwezi" : q === 1 ? "mwezi 1" : `miezi ${q}`);
    const util = (v: boolean) => (v ? "vimejumuishwa" : "unalipa wewe");
    const parts = [
      t.rent != null ? `kodi ${rwf(t.rent)} kwa mwezi` : null,
      t.monthsInAdvance != null ? `${miezi(t.monthsInAdvance)} mbele` : null,
      t.depositMonths != null ? (t.depositMonths === 0 ? "hakuna amana" : `amana ya ${miezi(t.depositMonths)}`) : null,
      free ? "hakuna kamisheni ya dalali" : t.commissionPct != null ? `kamisheni ya dalali ${pctOf(t.commissionPct)} ya kodi ya mwezi mmoja` : null,
      t.waterIncluded != null ? `maji ${util(t.waterIncluded)}` : null,
      t.electricityIncluded != null ? `umeme ${util(t.electricityIncluded)}` : null,
      t.leaseMonths != null ? `mkataba wa ${miezi(t.leaseMonths)}` : null,
      t.moveIn ? `kuhamia kuanzia ${t.moveIn.slice(8, 10).replace(/^0/, "")} ${MO_SW[Number(t.moveIn.slice(5, 7)) - 1]}` : null,
    ].filter(Boolean);
    if (!parts.length) return null;
    return `Dalali amethibitisha: ${parts.join(", ")}.${total ? ` Kuhamia: ${total}.` : ""}`;
  }
  if (lang === "ar") {
    const util = (v: boolean) => (v ? "ضمن الإيجار" : "على المستأجر");
    const parts = [
      t.rent != null ? `الإيجار ${rwf(t.rent)} في الشهر` : null,
      t.monthsInAdvance != null ? `${months(t.monthsInAdvance, lang)} مقدماً` : null,
      t.depositMonths != null ? (t.depositMonths === 0 ? "بلا تأمين" : `${months(t.depositMonths, lang)} تأميناً`) : null,
      free ? "بلا عمولة وسيط" : t.commissionPct != null ? `عمولة الوسيط ${pctOf(t.commissionPct)} من إيجار شهر` : null,
      t.waterIncluded != null ? `الماء ${util(t.waterIncluded)}` : null,
      t.electricityIncluded != null ? `الكهرباء ${util(t.electricityIncluded)}` : null,
      t.leaseMonths != null ? `عقد لمدة ${months(t.leaseMonths, lang)}` : null,
      t.moveIn ? `الانتقال من ${dayMonth(t.moveIn)}` : null,
    ].filter(Boolean);
    if (!parts.length) return null;
    return `أكّد الوسيط: ${parts.join("، ")}.${total ? ` للانتقال: ${total}.` : ""}`;
  }
  if (lang === "rw") {
    const util = (v: boolean) => (v ? "ari mu bukode" : "ntabwo ari mu bukode");
    const parts = [
      t.rent != null ? `ubukode ${rwf(t.rent)} ku kwezi` : null,
      t.monthsInAdvance != null ? `kwishyura ${months(t.monthsInAdvance, lang)} mbere` : null,
      t.depositMonths != null ? (t.depositMonths === 0 ? "nta ngwate" : `ingwate y'${months(t.depositMonths, lang)}`) : null,
      free ? "nta komisiyo" : t.commissionPct != null ? `komisiyo ya ${pctOf(t.commissionPct)} y'ubukode bw'ukwezi kumwe` : null,
      t.waterIncluded != null ? `amazi ${util(t.waterIncluded)}` : null,
      t.electricityIncluded != null ? `amashanyarazi ${util(t.electricityIncluded)}` : null,
      t.leaseMonths != null ? `amasezerano y'${months(t.leaseMonths, lang)}` : null,
      t.moveIn ? `kwimuka guhera ${dayMonth(t.moveIn)}` : null,
    ].filter(Boolean);
    if (!parts.length) return null;
    return `Byemejwe na komisiyoneri: ${parts.join(", ")}.${total ? ` Kwimukira: ${total}.` : ""}`;
  }
  const util = (v: boolean) => (v ? "included" : "paid by you");
  const parts = [
    t.rent != null ? `rent ${rwf(t.rent)} a month` : null,
    t.monthsInAdvance != null ? `${months(t.monthsInAdvance, lang)} up front` : null,
    t.depositMonths != null ? (t.depositMonths === 0 ? "no deposit" : `${months(t.depositMonths, lang)} deposit`) : null,
    free ? "no broker's commission" : t.commissionPct != null ? `broker's commission ${pctOf(t.commissionPct)} of a month's rent` : null,
    t.waterIncluded != null ? `water ${util(t.waterIncluded)}` : null,
    t.electricityIncluded != null ? `electricity ${util(t.electricityIncluded)}` : null,
    t.leaseMonths != null ? `${t.leaseMonths}-month lease` : null,
    t.moveIn ? `move in from ${dayMonth(t.moveIn)}` : null,
  ].filter(Boolean);
  if (!parts.length) return null;
  return `Confirmed with the broker: ${parts.join(", ")}.${total ? ` To move in: ${total}.` : ""}`;
}

/** The languages the line writes in (language.ts); a confirmation is worded in each. fr and sw are machine-written (native review sheet). */
export type ConfirmLang = DealLang | "fr" | "sw";

/**
 * Where the tenant meets: the place the broker named, else the home's map pin (`pin`, a link), else its
 * area. Chosen by viewing-loop-pure.ts meetingSpot; here it is only worded.
 */
export type MeetingSpot = { kind: "place" | "pin" | "area"; text: string } | null;

/**
 * The tenant's booking confirmation (2026-11-22): the time, where, who meets them, and what is still open.
 * "{rep} from Mkan will meet you there" is true: Mkan's person is at every viewing. `toConfirm`: no term was
 * confirmed with the broker (the booking was settled by the line, not typed with `--advance=…`), so the
 * months up front, deposit and utilities are settled at the viewing.
 */
export function viewingConfirmedMessage(
  lang: ConfirmLang,
  v: { title: string; label: string; place: string | null; rep: string; terms?: string | null; spot?: MeetingSpot; toConfirm?: boolean },
): string {
  const spot: MeetingSpot = v.spot ?? (v.place ? { kind: "place", text: v.place } : null);
  const where = spot ? ` · ${spot.text}` : "";
  const open = !!v.toConfirm && !v.terms;
  let body: string;
  switch (lang) {
    case "ar":
      body = `تم تأكيد المعاينة: «${v.title}»، ${v.label}${where}. ${v.rep} من مكان سيلتقي بك هناك مع الوسيط. أحضر هويتك؛ إن أعجبك المنزل نكتب العقد ونوقّعه في اليوم نفسه.${open ? " ما لم يؤكده الوسيط بعد (المقدّم والتأمين والخدمات) نحسمه في المعاينة." : ""} أخبرنا هنا إن تغيّر شيء.`;
      break;
    case "rw":
      body = `Gusura byemejwe: "${v.title}", ${v.label}${where}. ${v.rep} wo muri Mkan azahurira nawe aho hamwe na komisiyoneri. Uzane indangamuntu; niba uyikunze, amasezerano yandikwa agasinywa uwo munsi.${open ? " Ibitaremezwa na komisiyoneri (amafaranga ya mbere, ingwate, amazi n'amashanyarazi) tubyemeza mu gusura." : ""} Tubwire hano niba hari icyahindutse.`;
      break;
    case "fr":
      body = `Visite confirmée : « ${v.title} », ${v.label}${where}. ${v.rep} de Mkan vous y retrouvera avec le courtier. Apportez votre pièce d'identité ; si le logement vous plaît, le bail est rédigé et signé le jour même.${open ? " Ce que le courtier n'a pas encore confirmé (mois d'avance, caution, eau et électricité), nous le réglons pendant la visite." : ""} Dites-nous ici si quelque chose change.`;
      break;
    case "sw":
      body = `Ziara imethibitishwa: "${v.title}", ${v.label}${where}. ${v.rep} wa Mkan atakutana nawe hapo pamoja na dalali. Lete kitambulisho; ukipenda nyumba, mkataba huandikwa na kusainiwa siku hiyohiyo.${open ? " Yale ambayo dalali hajathibitisha bado (kodi ya mbele, amana, maji na umeme) tutayamaliza wakati wa ziara." : ""} Tuambie hapa kama kuna mabadiliko.`;
      break;
    default:
      body = `Viewing confirmed: "${v.title}", ${v.label}${where}. ${v.rep} from Mkan will meet you there, with the broker. Bring your ID; if you like it, the lease is written and signed the same day.${open ? " Whatever the broker hasn't confirmed yet (months up front, deposit, water and electricity) we settle at the viewing." : ""} Tell us here if anything changes.`;
  }
  return v.terms ? `${body}\n${v.terms}` : body;
}

/**
 * "today" / "tomorrow" in Kigali for a viewing at `at`, seen from `now`; null further out (the date says
 * it). The 24 h reminder fires 3–25 h ahead, so a viewing booked in the morning for 16:00 got "tomorrow"
 * on the day itself (2026-11-08).
 */
export function kigaliDayWord(at: Date, now: Date): "today" | "tomorrow" | null {
  const day = (d: Date) => Math.floor((d.getTime() + KIGALI_MS) / 86_400_000);
  const diff = day(at) - day(now);
  return diff === 0 ? "today" : diff === 1 ? "tomorrow" : null;
}

export const viewingReminderMessage = (lang: Lang, v: { title: string; label: string; rep: string }, which: "24h" | "2h", day: "today" | "tomorrow" | null = "tomorrow"): string =>
  phrase(which === "2h" ? "reminder2h" : "reminderDay", lang, { home: v.title, when: v.label, day });

/** The 48-hour rule's one nudge, a day after the broker said yes and the tenant has not named a time. */
export function dealNudgeMessage(lang: Lang, title: string, rep: string, slotsLine?: string | null): string {
  // With times to offer the line asks "which suits you?" (dealSlotsAskLine, which names the person itself).
  if (slotsLine) {
    const free = { ar: `«${title}» ما زال متاحاً.`, rw: `"${title}" iracyahari.`, fr: `« ${title} » est toujours libre.`, sw: `"${title}" bado ipo.`, en: `"${title}" is still free.` };
    return `${(free as Partial<Record<Lang, string>>)[lang] ?? free.en}\n${slotsLine}`;
  }
  // The line confirms the time with the broker itself now (viewing-loop.ts); the person from Mkan comes to the viewing.
  const free = isFreeMode();
  if (lang === "ar") return `«${title}» ما زال متاحاً. أخبرني باليوم والساعة المناسبين لك وأؤكد المعاينة مع الوسيط.${free ? "" : ` يحضر ${rep} من مكان معك.`}`;
  if (lang === "rw") return `"${title}" iracyahari. Mbwira umunsi n'isaha bikubereye, mbyemeze na komisiyoneri.${free ? "" : ` ${rep} wo muri Mkan azazana nawe.`}`;
  if (lang === "fr") return `« ${title} » est toujours libre. Dites-moi quel jour et quelle heure vous conviennent et je fixe la visite avec le courtier.${free ? "" : ` ${rep} de Mkan vous accompagne.`}`;
  return `"${title}" is still free. Tell me a day and time that suits you and I'll fix the viewing with the broker.${free ? "" : ` ${rep} from Mkan comes with you.`}`;
}

/**
 * After "how did the viewing go?", an answer that is neither a yes nor a no. It used to be "Thanks! Someone
 * from Mkan will read this and answer you here" — and nobody did (2026-11-14). The question is asked again,
 * plainly; the person who was at the viewing reads what they wrote in #mkan.
 */
export function afterViewingUnsureText(lang: DealLang, title: string): string {
  if (lang === "ar") return `شكراً لإخبارك. لأتأكد: هل تريد أخذ «${title}» أم لا يناسبك؟`;
  if (lang === "rw") return `Murakoze kumbwira. Kugira ngo mbyumve neza: urashaka gufata "${title}", cyangwa ntiyagukunze?`;
  if (lang === "fr") return `Merci de me l'avoir dit. Pour être sûr : voulez-vous prendre « ${title} », ou ça ne vous convient pas ?`;
  return `Thanks for telling me. Just to be sure: do you want to take "${title}", or is it not for you?`;
}

export function afterViewingMessage(lang: DealLang, title: string): string {
  if (lang === "ar") return `كيف كانت معاينة «${title}»؟ هل تريد أخذه أم لا يناسبك؟`;
  if (lang === "rw") return `Gusura "${title}" byagenze bite? Urashaka kuyifata, cyangwa ntiyagukunze?`;
  if (lang === "fr") return `Comment s'est passée la visite de « ${title} » ? Voulez-vous la prendre, ou ça ne vous convient pas ?`;
  return `How did the viewing of "${title}" go? Do you want to take it, or is it not for you?`;
}

// ── after the viewing ───────────────────────────────────────────────────
// "How did the viewing go? Reply 1 if you want to take it, 2 if not" (afterViewingMessage) had no
// reader: a "1" picked home #1 of the chat and could ask a broker about another home (2026-11-06).
// Word ends are a lookahead, not \b: \b is ASCII-only even under /u, so it never matches after نعم.

const WANT_IT = /^\s*(?:1|yes|yeah|yep|sure|i\s+(?:want|will\s+take|'?ll\s+take|like)\s+it|i\s+take\s+it|take\s+it|we(?:'?ll|\s+will)\s+take\s+it|we\s+want\s+it|yego|ndayishaka|ndayifata|oui|je\s+la\s+prends|ndiyo|nimeipenda|nimeichukua|ninaitaka|i\s+(?:did|took\s+it|got\s+it)|yes\s+i\s+did|nayifashe|nayifatiye|j['’]ai\s+pris|je\s+l['’]ai\s+prise?|نعم|أريده|اريده|أبغاه|ابغاه|تمام|أخذته|اخذته)(?=$|[\s.,!?؟،])/iu;
const NOT_IT = /^\s*(?:2|no|nope|not\s+for\s+me|i\s+don'?t\s+(?:want|like)\s+it|(?:i\s+)?did(?:n'?t|\s+not)\s+like(?:\s+it)?|oya|ntabwo|ntayo|non|hapana|sikuipenda|sikuichukua|sitaki|i\s+(?:did\s*n['’]?t|did\s+not|haven['’]?t|have\s+not)(?:\s+take\s+it)?|not\s+yet|je\s+ne\s+l['’]ai\s+pas\s+prise?|pas\s+(?:du\s+tout|encore)|ntabwo\s+nayifashe|لا|ما\s+عجبني|ما\s+يناسبني|ما\s+أخذته|ما\s+اخذته)(?=$|[\s.,!?؟،])/iu;

/** The tenant's answer to "how did the viewing go?": want / not / anything else (a person reads it). */
export function readAfterViewing(text: string): "want" | "not" | null {
  const t = text.trim().replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660));
  if (NOT_IT.test(t)) return "not";
  if (WANT_IT.test(t)) return "want";
  return null;
}

/**
 * Does "how did it go?" still take the tenant's next message? While the deal is open, yes. Once it is closed
 * (signed / paid / lost) only a bare 1 or 2 is still its answer — else it would pick a home of the chat. Anything
 * else is the chat's: on 2026-12-31 a tenant said no, was offered another home, and every message after that was
 * answered by the closed deal ("What we agreed stands"), so the yes to that home could never arrive.
 */
export function afterViewingHolds(dealStatus: string | null | undefined, text: string): boolean {
  if (dealStatus !== "SIGNED" && dealStatus !== "PAID" && dealStatus !== "LOST") return true;
  return /^\s*[12١٢]\s*[.!]?\s*$/.test(text);
}

/**
 * The tenant wants the home. The line tells the broker at once (deal.ts recordAfterViewing); the person from
 * Mkan who came to the viewing arranges the signing. It used to promise "I'll … come back to you here with
 * the lease and what to pay", which nothing in the line did.
 */
export function afterViewingWantText(lang: DealLang, title: string, rep = "Mkan"): string {
  if (isFreeMode()) {
    if (lang === "ar") return `رائع! أخبرت الوسيط أنك تريد «${title}». هو من يرتب معك التوقيع وما تدفعه.`;
    if (lang === "rw") return `Ni byiza! Nabwiye komisiyoneri ko ushaka "${title}". Ni we muzumvikana gusinya n'ibyo uzishyura.`;
    if (lang === "fr") return `Parfait ! J'ai dit au courtier que vous voulez « ${title} ». C'est lui qui s'occupe avec vous de la signature et de ce qu'il y a à payer.`;
    return `Great! I've told the broker you want "${title}". They'll sort out the signing and what to pay with you.`;
  }
  if (lang === "ar") return `رائع! أخبرت الوسيط أنك تريد «${title}». ${rep} من مكان، الذي حضر المعاينة معك، يرتب معكما توقيع العقد وما تدفعه.`;
  if (lang === "rw") return `Ni byiza! Nabwiye komisiyoneri ko ushaka "${title}". ${rep} wo muri Mkan, wari kumwe nawe mu gusura, ni we utegura gusinya amasezerano n'ibyo uzishyura.`;
  if (lang === "fr") return `Parfait ! J'ai dit au courtier que vous voulez « ${title} ». ${rep} de Mkan, qui était avec vous à la visite, organise avec vous deux la signature et ce qu'il y a à payer.`;
  return `Great! I've told the broker you want "${title}". ${rep} from Mkan, who came to the viewing with you, arranges the signing and what to pay with you both.`;
}

/** To the broker, the moment the tenant says they want the home. */
export function tenantWantsBrokerMessage(v: { title: string; ref: string; rep: string }): string {
  return isFreeMode()
    ? `Good news: the client who saw ${v.title} wants to take it. They'll be in touch to sort out the signing with you. Thank you!`
    : `Good news from Mkan: our tenant wants to take ${v.title}. ${v.rep} from Mkan will arrange the signing with you. Murakoze!`;
}

export function afterViewingNotText(lang: DealLang): string {
  if (lang === "ar") return "شكراً لإخبارك. ما الذي يجب أن يتغير: المنطقة، الميزانية أم الحجم؟ اكتبه وسأبحث لك عن منازل أخرى.";
  if (lang === "rw") return "Murakoze kumbwira. Ni iki gikwiye guhinduka: agace, amafaranga cyangwa ubunini? Bwandike ngushakire izindi nzu.";
  if (lang === "fr") return "Merci de me l'avoir dit. Qu'est-ce qui doit changer : le quartier, le budget ou la taille ? Écrivez-le et je chercherai d'autres logements.";
  return "Thanks for telling me. What should change — the area, the budget or the size? Write it and I'll look for other homes.";
}

/** A home offered in a message (a follow-up, or "not this one" after a viewing): one line each. */
export type OfferHome = { id: number; bedrooms: number | null; zone: string | null; rent: number | null };

/** "2-bedroom in Kabeza, RWF 350,000 a month (K6711)" — in the tenant's language; fr and sw are machine-written. */
export function offerHomeLine(lang: ConfirmLang, h: OfferHome): string {
  const rent = h.rent != null ? rwf(h.rent) : null;
  const place = (l: "en" | "ar" | "rw") => zoneLabel(h.zone, l);
  // "2-bedroom in Kimironko, RWF 350,000 a month (K6711)": what it is, where, what it costs.
  const line = (what: string, where: string | null, price: string | null) => `${what}${where ? ` ${where}` : ""}${price ? `, ${price}` : ""}`;
  switch (lang) {
    case "ar":
      return line(h.bedrooms ? `${h.bedrooms} غرف نوم` : "منزل", place("ar") ? `في ${place("ar")}` : null, rent ? `${rent} في الشهر` : null);
    case "rw":
      return line(h.bedrooms ? (h.bedrooms === 1 ? "icyumba kimwe" : `ibyumba ${h.bedrooms}`) : "inzu", place("rw") ? `muri ${place("rw")}` : null, rent ? `${rent} ku kwezi` : null);
    case "fr":
      return line(h.bedrooms ? `${h.bedrooms} chambre${h.bedrooms > 1 ? "s" : ""}` : "logement", place("en") ? `à ${place("en")}` : null, rent ? `${rent} par mois` : null);
    case "sw":
      return line(h.bedrooms ? `nyumba ya ${h.bedrooms === 1 ? "chumba 1" : `vyumba ${h.bedrooms}`}` : "nyumba", place("en") ? `${place("en")}` : null, rent ? `${rent} kwa mwezi` : null);
    default:
      return line(h.bedrooms ? `${h.bedrooms}-bedroom` : "home", place("en") ? `in ${place("en")}` : null, rent ? `${rent} a month` : null);
  }
}

/**
 * "Not for me" after the viewing: the line goes on by itself (2026-11-22). Two next-best homes when the brief
 * finds any (never one already shown or taken), else the question that unblocks the search.
 */
export function afterViewingNotHomesText(lang: ConfirmLang, homes: readonly OfferHome[]): string {
  if (homes.length === 0) return afterViewingNotText(lang === "ar" || lang === "rw" || lang === "fr" ? lang : "en");
  // One home, plain words (Track E): no list, no code. The next best one; a second only if they ask.
  const line = offerHomeLine(lang, homes[0]!);
  switch (lang) {
    case "ar":
      return `شكراً لإخبارك. وجدت لك واحداً آخر: ${line}. أتأكد من وسيطه أنه متاح؟`;
    case "rw":
      return `Murakoze kumbwira. Nabonye indi: ${line}. Mbaze komisiyoneri wayo niba iracyahari?`;
    case "fr":
      return `Merci de me l'avoir dit. J'en ai trouvé un autre : ${line}. Je vérifie auprès du courtier qu'il est libre ?`;
    case "sw":
      return `Asante kwa kuniambia. Nimepata nyingine: ${line}. Nimuulize dalali kama bado ipo?`;
    default:
      return `Thanks for telling me. I found another one: ${line}. Want me to check with its broker that it's free?`;
  }
}

/**
 * "I'll take it" after the viewing: the move-in terms and the one question left — which day to sign. Nobody
 * is promised: the line asks the broker for the day itself (tenantSigningBrokerMessage), Mkan's person is
 * there for the signing as he was at the viewing. `moveIn`: rent + what is paid at signing, from the Deal.
 */
export function afterViewingLikedText(lang: DealLang, v: { title: string; rent: number | null; upfront: number | null; rep: string }): string {
  const money = v.rent != null ? { rent: rwf(v.rent), up: v.upfront != null ? rwf(v.upfront) : null } : null;
  if (lang === "ar")
    return [`رائع! أخبرت الوسيط أنك تريد «${v.title}».`, money ? `الإيجار ${money.rent} في الشهر${money.up ? `، وما يُدفع عند التوقيع نحو ${money.up}` : ""}.` : null, `أي يوم يناسبك للتوقيع؟ أرسل اليوم والوقت، وأتفق عليه مع الوسيط.${isFreeMode() ? "" : ` ${v.rep} من مكان يحضر معك.`}`].filter(Boolean).join(" ");
  if (lang === "rw")
    return [`Ni byiza! Nabwiye komisiyoneri ko ushaka "${v.title}".`, money ? `Ubukode ni ${money.rent} ku kwezi${money.up ? `, kandi mu gusinya wishyura hafi ${money.up}` : ""}.` : null, `Ni uwuhe munsi wasinyaho? Ohereza umunsi n'isaha, ndabyumvikanaho na komisiyoneri.${isFreeMode() ? "" : ` ${v.rep} wo muri Mkan azaba ahari.`}`].filter(Boolean).join(" ");
  if (lang === "fr")
    return [`Parfait ! J'ai dit au courtier que vous voulez « ${v.title} ».`, money ? `Le loyer est de ${money.rent} par mois${money.up ? `, et environ ${money.up} se paient à la signature` : ""}.` : null, `Quel jour vous convient pour signer ? Envoyez un jour et une heure, je le fixe avec le courtier.${isFreeMode() ? "" : ` ${v.rep} de Mkan sera là, comme à la visite.`}`].filter(Boolean).join(" ");
  return [`Great! I've told the broker you want "${v.title}".`, money ? `Rent is ${money.rent} a month${money.up ? `, and about ${money.up} is paid when you sign` : ""}.` : null, `Which day suits you to sign? Send a day and time and I'll fix it with the broker.${isFreeMode() ? "" : ` ${v.rep} from Mkan will be there, as at the viewing.`}`].filter(Boolean).join(" ");
}

/** The tenant named a day to sign: noted, and asked of the broker. */
export function signingNotedText(lang: DealLang, v: { title: string; label: string; rep: string }): string {
  if (lang === "ar") return `تمام: التوقيع على «${v.title}» ${v.label}. أطلب من الوسيط تأكيده الآن، وسأراسلك هنا فور رده.${isFreeMode() ? "" : ` ${v.rep} من مكان سيحضر.`}`;
  if (lang === "rw") return `Yego: gusinya "${v.title}" ${v.label}. Ndimo kubisaba komisiyoneri, nzakwandikira hano akimara gusubiza.${isFreeMode() ? "" : ` ${v.rep} wo muri Mkan azaba ahari.`}`;
  if (lang === "fr") return `C'est noté : signature de « ${v.title} » ${v.label}. Je demande au courtier de confirmer maintenant et je vous écris ici dès qu'il répond.${isFreeMode() ? "" : ` ${v.rep} de Mkan sera là.`}`;
  return `Got it: signing for "${v.title}" on ${v.label}. I'm asking the broker to confirm it now and I'll message you here as soon as they answer.${isFreeMode() ? "" : ` ${v.rep} from Mkan will be there.`}`;
}

/** To the broker: the tenant named a day to sign. */
export function signingBrokerMessage(v: { title: string; ref: string; label: string; rep: string }): string {
  return isFreeMode()
    ? `Hi, our client would like to sign for ${v.title} on ${v.label}. Does that work for you? If not, send another day and time.`
    : `Mkan here. Our tenant would like to sign for ${v.title} (${v.ref}) on ${v.label}. Does that work? Reply 1 = yes, or send another day and time. ${v.rep} from Mkan will be there.`;
}

/** After the rep or the lease already closed the deal: the tenant's late "1 / 2" changes nothing. */
export function afterViewingClosedText(lang: DealLang): string {
  if (lang === "ar") return "شكراً لك! ما اتفقنا عليه محفوظ، وسنكمل معك من هناك.";
  if (lang === "rw") return "Murakoze! Ibyo twumvikanyeho birakomeje, tuzakomeza uko byagenze.";
  if (lang === "fr") return "Merci ! Ce que nous avons convenu tient toujours, et nous continuons à partir de là.";
  return "Thank you! What we agreed stands, and we carry on from there.";
}

/** The viewing's "which day to sign?" asked again, when the answer was neither a day nor a time. */
export function signingAskAgainText(lang: DealLang, title: string): string {
  if (lang === "ar") return `أي يوم ووقت يناسبك لتوقيع «${title}»؟ مثلاً «غداً 10 صباحاً».`;
  if (lang === "rw") return `Ni uwuhe munsi n'isaha wasinyaho "${title}"? Urugero: "ejo saa yine".`;
  if (lang === "fr") return `Quel jour et à quelle heure vous conviennent pour signer « ${title} » ? Par exemple « demain 10 h ».`;
  return `Which day and time suits you to sign for "${title}"? For example "tomorrow 10am".`;
}
