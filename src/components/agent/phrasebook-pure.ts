/**
 * The phrasebook — fixed notices in five languages, deterministic (2026-11-29).
 *
 * These are the lines that must read the same every time (and are the fallback when voice.ts cannot
 * write one): the broker has not answered, a home was taken, a follow-up, a soft close, slots, a booking,
 * reminders, the error line, the STOP confirmation, the free-viewing line. House style: short, warm, local;
 * never "cards", never "#1234" (the home's name + its K-code), no boilerplate tail, no promise that a
 * person will call or reply.
 *
 * review: native — the rw, sw, fr and ar lines below are drafted, not yet read by a native speaker:
 *   rw  every kind (Kigali register; "broker" and "viewing" loans are how Kigali texts)
 *   sw  every kind (Swahili, Kenya/Tanzania-neutral)
 *   fr  every kind (vouvoiement, Kigali/Rwandan French)
 *   ar  every kind (light Gulf/Sudan-friendly Modern Standard; short, warm)
 * The native read goes through `pnpm agent:rw-samples`-style review: change a line here, never at a call site.
 */
import { isLang, type Lang } from "./language";

export type PhraseKind =
  | "brokerPending"
  | "homeTaken"
  | "followUp"
  | "softClose"
  | "slotOffer"
  | "bookingConfirmed"
  | "reminderDay"
  | "reminder2h"
  | "error"
  | "stopConfirm"
  | "freeViewing";

export interface PhraseFacts {
  /** The home's name as people know it ("2-bedroom in Kimironko"). */
  home?: string | null;
  /** The K-code ("K6523"). */
  ref?: string | null;
  /** The next best home, when one exists (homeTaken). */
  nextHome?: string | null;
  nextRef?: string | null;
  /** A time as it should read ("tomorrow 10:00", "Sat 4 pm"). */
  when?: string | null;
  /** reminderDay: the viewing is today or tomorrow (default tomorrow). */
  day?: "today" | "tomorrow" | null;
  /** Offered slots as they should read. */
  slots?: string[];
}

type Fn = (f: PhraseFacts, h: string, n: string) => string;
type Book = Record<PhraseKind, Fn[]>;

const GENERIC_HOME: Record<Lang, string> = {
  en: "that home",
  rw: "iyo nzu",
  fr: "ce logement",
  sw: "nyumba hiyo",
  ar: "هذا البيت",
};

const label = (title: string | null | undefined, ref: string | null | undefined, lang: Lang): string => {
  const t = title?.trim();
  const r = ref?.trim();
  if (t && r) return t.includes(r) ? t : `${t} (${r})`;
  return t || r || GENERIC_HOME[lang];
};

const slotsOf = (f: PhraseFacts) => (f.slots ?? []).filter(Boolean).join(" / ");
const when = (f: PhraseFacts) => f.when ?? "";

const EN: Book = {
  brokerPending: [(_f, h) => `Still waiting on the broker for ${h}. I'll tell you the moment I hear.`],
  homeTaken: [(f, h, n) => (f.nextHome || f.nextRef ? `Sorry, ${h} just got taken. Closest to what you want now: ${n}. Shall we see it?` : `Sorry, ${h} just got taken. Want me to look for another?`)],
  followUp: [() => "Hi, Mkan here. Did any of those homes work for you?", () => "Quick one from Mkan: shall I keep looking, or has one caught your eye?"],
  softClose: [() => "No rush at all. Whenever you're ready, message here and we'll pick up.", () => "I'll leave it here for now. Write any time and I'll search again."],
  slotOffer: [(f, h) => `${h} can be seen ${slotsOf(f)}. Which suits you?`],
  bookingConfirmed: [(f, h) => `Booked: ${h}, ${when(f)}. Someone from Mkan meets you there.`],
  reminderDay: [(f, h) => `Reminder: ${f.day === "today" ? "today" : "tomorrow"} you're seeing ${h}, ${when(f)}. Still good?`],
  reminder2h: [(f, h) => `${h} in 2 hours (${when(f)}). We'll be there.`],
  error: [() => "Sorry, something slipped on my side. Please send that again."],
  stopConfirm: [() => "Done, I won't message you again. Send START any time to hear from us."],
  freeViewing: [() => "Seeing a home with Mkan costs you nothing, and one of us comes along."],
};

const RW: Book = {
  brokerPending: [(_f, h) => `Ndacyategereje broker wa ${h}. Ako kanya ansubije ndakubwira.`],
  homeTaken: [(f, h, n) => (f.nextHome || f.nextRef ? `Mbabarira, ${h} yamaze gufatwa. Iyegereye ibyo ushaka ubu ni ${n}. Wifuza kuyireba?` : `Mbabarira, ${h} yamaze gufatwa. Wifuza ko nkurebera indi?`)],
  followUp: [() => "Muraho, ni Mkan. Hari inzu muri zo wakunze?", () => "Mkan ongeye kukwandikira: nkomeze gushaka, cyangwa hari iyo wakunze?"],
  softClose: [() => "Nta cyihutirwa. Nubona ushaka gukomeza, wandikire hano.", () => "Reka mbyihoreze ubu. Wandike igihe cyose nzongera nshake."],
  slotOffer: [(f, h) => `${h} yareberwa ${slotsOf(f)}. Ni ryari byakunogeye?`],
  bookingConfirmed: [(f, h) => `Byemejwe: ${h}, ${when(f)}. Umuntu wa Mkan arahahurira nawe.`],
  reminderDay: [(f, h) => `Wibuke: ${f.day === "today" ? "uyu munsi" : "ejo"} urareba ${h}, ${when(f)}. Biracyakunogeye?`],
  reminder2h: [(f, h) => `${h} mu masaha 2 (${when(f)}). Turahari.`],
  error: [() => "Mbabarira, hari ikitagenze neza kuri jye. Wongere ukohereze."],
  stopConfirm: [() => "Ntabwo nzongera kukwandikira. Wandike START igihe wifuza kongera kutwumva."],
  freeViewing: [() => "Kureba inzu hamwe na Mkan ni ubuntu, kandi umwe muri twe azajyana nawe."],
};

const FR: Book = {
  brokerPending: [(_f, h) => `L'agent de ${h} n'a pas encore répondu. Je vous dis dès que j'ai sa réponse.`],
  homeTaken: [(f, h, n) => (f.nextHome || f.nextRef ? `Désolé, ${h} n'est plus disponible. Le plus proche de ce que vous cherchez : ${n}. On le visite ?` : `Désolé, ${h} n'est plus disponible. Je vous en cherche un autre ?`)],
  followUp: [() => "Bonjour, c'est Mkan. L'un de ces logements vous a plu ?", () => "Mkan à nouveau : je continue à chercher, ou l'un d'eux vous convient ?"],
  softClose: [() => "Aucune pression. Quand vous voulez, écrivez-moi ici et on reprend.", () => "Je m'arrête là pour l'instant. Écrivez quand vous voulez, je relance la recherche."],
  slotOffer: [(f, h) => `${h} peut se visiter : ${slotsOf(f)}. Quel moment vous convient ?`],
  bookingConfirmed: [(f, h) => `C'est confirmé : ${h}, ${when(f)}. Quelqu'un de Mkan vous retrouve sur place.`],
  reminderDay: [(f, h) => `Pour rappel : ${f.day === "today" ? "aujourd'hui" : "demain"}, visite de ${h}, ${when(f)}. Toujours d'accord ?`],
  reminder2h: [(f, h) => `${h} dans 2 heures (${when(f)}). On y sera.`],
  error: [() => "Désolé, un souci de mon côté. Pouvez-vous renvoyer votre message ?"],
  stopConfirm: [() => "C'est noté, je ne vous écrirai plus. Envoyez START quand vous voulez reprendre."],
  freeViewing: [() => "Visiter avec Mkan est gratuit pour vous, et l'un de nous vous accompagne."],
};

const SW: Book = {
  brokerPending: [(_f, h) => `Bado nasubiri dalali wa ${h}. Nikipata jibu nitakuambia mara moja.`],
  homeTaken: [(f, h, n) => (f.nextHome || f.nextRef ? `Samahani, ${h} imeshachukuliwa. Iliyo karibu zaidi na unachotaka sasa ni ${n}. Tukaiangalie?` : `Samahani, ${h} imeshachukuliwa. Nikutafutie nyingine?`)],
  followUp: [() => "Habari, ni Mkan. Kuna nyumba kati ya zile uliyoipenda?", () => "Mkan tena: niendelee kutafuta, au kuna iliyokuvutia?"],
  softClose: [() => "Hakuna haraka. Ukiwa tayari, niandikie hapa tuendelee.", () => "Nasimama hapa kwa sasa. Andika wakati wowote nitatafuta tena."],
  slotOffer: [(f, h) => `${h} inaweza kuonekana ${slotsOf(f)}. Ipi inakufaa?`],
  bookingConfirmed: [(f, h) => `Imethibitishwa: ${h}, ${when(f)}. Mtu wa Mkan atakutana nawe hapo.`],
  reminderDay: [(f, h) => `Kumbusho: ${f.day === "today" ? "leo" : "kesho"} unaiona ${h}, ${when(f)}. Bado inakufaa?`],
  reminder2h: [(f, h) => `${h} baada ya saa 2 (${when(f)}). Tutakuwepo.`],
  error: [() => "Samahani, kuna hitilafu upande wangu. Tafadhali tuma tena."],
  stopConfirm: [() => "Sawa, sitakutumia ujumbe tena. Tuma START wakati wowote ukitaka kurudi."],
  freeViewing: [() => "Kuona nyumba na Mkan ni bure kwako, na mmoja wetu ataenda nawe."],
};

const AR: Book = {
  brokerPending: [(_f, h) => `ما زلت أنتظر ردّ وسيط ${h}. أخبرك فور وصول الرد.`],
  homeTaken: [(f, h, n) => (f.nextHome || f.nextRef ? `للأسف ${h} انحجز للتو. أقرب خيار لطلبك الآن: ${n}. نرتّب معاينته؟` : `للأسف ${h} انحجز للتو. تحب أدوّر لك على غيره؟`)],
  followUp: [() => "مرحبًا، معك مكان. هل أعجبك أحد هذه البيوت؟", () => "مكان مرة ثانية: أكمل البحث أم اخترت واحدًا؟"],
  softClose: [() => "ولا يهمك، خذ وقتك. وقت ما تحب اكتب لي هنا ونكمل.", () => "أتوقف هنا الآن. اكتب لي في أي وقت وأبحث من جديد."],
  slotOffer: [(f, h) => `يمكن معاينة ${h}: ${slotsOf(f)}. أي وقت يناسبك؟`],
  bookingConfirmed: [(f, h) => `تم الحجز: ${h}، ${when(f)}. شخص من مكان يقابلك هناك.`],
  reminderDay: [(f, h) => `تذكير: ${f.day === "today" ? "اليوم" : "غدًا"} معاينة ${h}، ${when(f)}. هل ما زال مناسبًا؟`],
  reminder2h: [(f, h) => `${h} بعد ساعتين (${when(f)}). سنكون هناك.`],
  error: [() => "عذرًا، حصل خلل من جهتي. ممكن ترسل رسالتك مرة ثانية؟"],
  stopConfirm: [() => "تمام، لن أراسلك بعد الآن. أرسل START متى أردت العودة."],
  freeViewing: [() => "المعاينة مع مكان مجانية لك، ويرافقك واحد منا."],
};

const BOOK: Record<Lang, Book> = { en: EN, rw: RW, fr: FR, sw: SW, ar: AR };

/** How many wordings a kind has (followUp and softClose have two, so a second one never repeats the first). */
export const phraseVariants = (kind: PhraseKind): number => EN[kind].length;

/** The line for a kind in a language. `variant` picks another wording (wraps). Unknown language reads English. */
export function phrase(kind: PhraseKind, lang: Lang, facts: PhraseFacts = {}, variant = 0): string {
  const l: Lang = isLang(lang) ? lang : "en";
  const fns = BOOK[l][kind];
  const fn = fns[((variant % fns.length) + fns.length) % fns.length]!;
  return fn(facts, label(facts.home, facts.ref, l), label(facts.nextHome, facts.nextRef, l));
}

/** Every language's wording of one kind, for "was this already said" checks across a chat that changed language. */
export const allPhrases = (kind: PhraseKind, facts: PhraseFacts = {}): string[] =>
  (Object.keys(BOOK) as Lang[]).flatMap((l) => BOOK[l][kind].map((_, i) => phrase(kind, l, facts, i)));

// ── free viewing ─────────────────────────────────────────────────────────────

/** Mkan's terms for a tenant (intro-pure.ts MKAN_TERMS: 10% from the broker, free viewing for Mkan's tenants): the viewing costs them nothing. */
export const freeViewingLine = (lang: Lang): string => phrase("freeViewing", lang);

const FREE_VIEWING_RE = /free viewing|viewing(?: is|:) free|free for you|costs you nothing|ni ubuntu|ni bure|gratuit|مجان/i;

/** A line Mkan already sent that is the free-viewing pitch, in any language. */
export const isFreeViewingLine = (text: string): boolean => (Object.keys(BOOK) as Lang[]).some((l) => text.includes(freeViewingLine(l))) || (FREE_VIEWING_RE.test(text) && /viewing|kureba|gusura|visit|معاينة|kuona|kuiona/i.test(text));

/** True once per chat, at the first offer to see a home: false when any earlier Mkan line already carried the pitch. */
export const shouldPitchFreeViewing = (sentHistory: readonly string[]): boolean => !sentHistory.some(isFreeViewingLine);

/** The text with the free-viewing line after it, once per chat: only when no earlier Mkan line (nor this one) already carries the pitch. */
export const withFreeViewing = (text: string, lang: Lang, sentHistory: readonly string[]): string =>
  shouldPitchFreeViewing(sentHistory) && !isFreeViewingLine(text) ? `${text}\n${freeViewingLine(lang)}` : text;

// ── a viewing the broker holds alone (MKAN_VIEWING_MODE=free, 2026-12-09) ─────────────────────

/** Who the tenant meets: the broker's name (when known) and number, and where. */
export interface FreeMeet {
  title: string;
  label: string;
  /** The broker's name, when it is known. */
  broker?: string | null;
  /** The broker's number, as the tenant can dial it. */
  phone?: string | null;
  /** Where to meet (the broker's place, the pin link or the area), already worded. */
  where?: string | null;
}

const whoFree = (m: FreeMeet): string => [m.broker?.trim(), m.phone?.trim()].filter(Boolean).join(" ");

/**
 * The booking confirmation when the broker meets the tenant alone: names the broker (name + number) and the meeting
 * point; no Mkan person, no fee, no terms. Five languages, deterministic.
 */
export function freeBookingConfirmed(lang: Lang, m: FreeMeet): string {
  const who = whoFree(m);
  const at = m.where ? ` · ${m.where}` : "";
  switch (lang) {
    case "ar":
      return `تم تأكيد المعاينة: «${m.title}»، ${m.label}${at}. ستلتقي الوسيط${who ? ` ${who}` : ""} هناك. اتصل به إن تأخرت، وأخبرنا هنا إن تغيّر شيء.`;
    case "rw":
      return `Gusura byemejwe: "${m.title}", ${m.label}${at}. Muzahurira na komisiyoneri${who ? ` ${who}` : ""} aho. Mumuhamagare nuramuka utinze, kandi utubwire hano niba hari icyahindutse.`;
    case "fr":
      return `Visite confirmée : « ${m.title} », ${m.label}${at}. Vous retrouvez le courtier${who ? ` ${who}` : ""} sur place. Appelez-le si vous avez du retard, et dites-nous ici si quelque chose change.`;
    case "sw":
      return `Ziara imethibitishwa: "${m.title}", ${m.label}${at}. Utakutana na dalali${who ? ` ${who}` : ""} hapo. Mpigie simu ukichelewa, na tuambie hapa kama kuna mabadiliko.`;
    default:
      return `Viewing confirmed: "${m.title}", ${m.label}${at}. You meet the broker${who ? ` ${who}` : ""} there. Call them if you're running late, and tell us here if anything changes.`;
  }
}

/** The short line that answers the tenant's time in the chat itself, when the booking is already made. */
export function freeBookedReply(lang: Lang, m: Pick<FreeMeet, "title" | "label">): string {
  switch (lang) {
    case "ar":
      return `تم الحجز: «${m.title}»، ${m.label}. أرسلت لك بيانات الوسيط للقائه هناك.`;
    case "rw":
      return `Byemejwe: "${m.title}", ${m.label}. Nakoherereje amakuru ya komisiyoneri muzahurira aho.`;
    case "fr":
      return `C'est réservé : « ${m.title} », ${m.label}. Je vous ai envoyé les coordonnées du courtier qui vous retrouve sur place.`;
    case "sw":
      return `Imewekwa: "${m.title}", ${m.label}. Nimekutumia maelezo ya dalali utakayekutana naye hapo.`;
    default:
      return `Booked: "${m.title}", ${m.label}. I've sent you the broker's details; you meet them there.`;
  }
}

/** A booked time the broker moved: the tenant is asked, the booking holds until they say yes. */
export function freeCounterToTenant(lang: Lang, m: { title: string; label: string }): string {
  switch (lang) {
    case "ar":
      return `الوسيط يطلب تغيير موعد «${m.title}» إلى ${m.label}. هل يناسبك؟ أرسل «نعم» أو اكتب وقتًا آخر. موعدك الحالي يبقى كما هو حتى تردّ.`;
    case "rw":
      return `Komisiyoneri asabye guhindura igihe cya "${m.title}" kikaba ${m.label}. Birakubereye? Subiza yego, cyangwa wandike ikindi gihe. Igihe cyawe cya mbere kiguma kugeza usubije.`;
    case "fr":
      return `Le courtier demande de décaler la visite de « ${m.title} » à ${m.label}. Ça vous va ? Répondez oui, ou écrivez un autre moment. Votre créneau actuel reste valable jusqu'à votre réponse.`;
    case "sw":
      return `Dalali anaomba kubadilisha ziara ya "${m.title}" iwe ${m.label}. Inakufaa? Jibu ndiyo, au andika wakati mwingine. Muda wako wa sasa unabaki hadi ujibu.`;
    default:
      return `The broker asks to move the viewing of "${m.title}" to ${m.label}. Does that work? Reply yes, or write another time. Your current time stands until you answer.`;
  }
}

/** Day 7 after the viewing: did they take it? (1 / 2, the same words "how did it go?" reads). */
export function tookItAsk(lang: Lang, title: string): string {
  switch (lang) {
    case "ar":
      return `مرحبًا من مكان. هل أخذت «${title}»؟ أرسل 1 إن أخذته، أو 2 إن لم تأخذه.`;
    case "rw":
      return `Muraho, ni Mkan. Wafashe "${title}"? Ohereza 1 niba wayifashe, cyangwa 2 niba utayifashe.`;
    case "fr":
      return `Bonjour, c'est Mkan. Avez-vous pris « ${title} » ? Répondez 1 si oui, 2 si non.`;
    case "sw":
      return `Habari, ni Mkan. Je, ulichukua "${title}"? Jibu 1 ukiichukua, au 2 kama hukuichukua.`;
    default:
      return `Hi, Mkan here. Did you take "${title}"? Reply 1 if you did, 2 if not.`;
  }
}

/** The thank-you after the tenant says whether they took it. */
export function tookItThanks(lang: Lang, took: boolean): string {
  if (took) return lang === "ar" ? "مبروك! سجلتها عندنا. شكرًا لثقتك." : lang === "rw" ? "Amahirwe masa! Narabyanditse. Murakoze." : lang === "fr" ? "Félicitations ! C'est noté, merci." : lang === "sw" ? "Hongera! Nimeandika. Asante." : "Congratulations! Noted, thank you.";
  return lang === "ar" ? "تمام، شكرًا لإخباري. إن أحببت أن أبحث لك عن غيره اكتب لي هنا." : lang === "rw" ? "Sawa, murakoze kumbwira. Niba ushaka ko nkurebera indi nzu, wandike hano." : lang === "fr" ? "D'accord, merci de me le dire. Si vous voulez que j'en cherche une autre, écrivez ici." : lang === "sw" ? "Sawa, asante kwa kuniambia. Ukitaka nikutafutie nyingine, andika hapa." : "Okay, thanks for telling me. If you'd like me to look for another, write here.";
}

/** The tenant's time falls outside the viewing hours/days (free mode): the nearest one that works. */
export function freeTimeAlt(lang: Lang, m: { label: string; alt: string }): string {
  switch (lang) {
    case "ar":
      return `${m.label} خارج أوقات المعاينة. هل يناسبك ${m.alt}؟ أرسل «نعم»، أو يوماً ووقتاً آخرين.`;
    case "rw":
      return `${m.label} ntibyemewe mu masaha yo gusura. ${m.alt} byagushobokera? Subiza yego, cyangwa wohereze undi munsi n'isaha.`;
    case "fr":
      return `${m.label} est hors des heures de visite. ${m.alt}, ça vous irait ? Répondez oui, ou envoyez un autre jour et une autre heure.`;
    case "sw":
      return `${m.label} iko nje ya saa za ziara. ${m.alt} inakufaa? Jibu ndiyo, au tuma siku na saa nyingine.`;
    default:
      return `${m.label} is outside viewing hours. Can you do ${m.alt}? Reply yes, or send another day and time.`;
  }
}
