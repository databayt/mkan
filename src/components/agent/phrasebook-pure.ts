/**
 * The phrasebook — fixed notices in five languages, deterministic (2026-11-29).
 *
 * These are the lines that must read the same every time (and are the fallback when voice.ts cannot
 * write one): the broker has not answered, a home was taken, a follow-up, a soft close, slots, a booking,
 * reminders, the error line, the STOP confirmation, the free-viewing line. House style: short, warm, local;
 * never "cards", never "#1234" (the home's name + its K-code), no boilerplate tail, no promise that a
 * person will call or reply.
 *
 * Track E (2026-12-09): every kind has several wordings (3 for most, 2 for the one-liners), the same number in every
 * language, picked by a seed (the home, the time, or the caller's own) so one chat never reads the same template twice
 * and a test reads the same words every run. No K-code is ever printed here: a code is an id, and a tenant sees one
 * only when they wrote it. The viewing wording follows MKAN_VIEWING_MODE: free (default) = the broker meets them.
 *
 * review: native — the rw, sw, fr and ar lines below are drafted, not yet read by a native speaker:
 *   rw  every kind (Kigali register; "broker" and "viewing" loans are how Kigali texts)
 *   sw  every kind (Swahili, Kenya/Tanzania-neutral)
 *   fr  every kind (vouvoiement, Kigali/Rwandan French)
 *   ar  every kind (light Gulf/Sudan-friendly Modern Standard; short, warm)
 * The native read goes through `pnpm agent:rw-samples`-style review: change a line here, never at a call site.
 */
import { isLang, type Lang } from "./language";
import { waitForPlaceLine } from "./meet-words-pure";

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
  /** The K-code ("K6523"): kept for callers, never printed. */
  ref?: string | null;
  /** Picks the wording (any stable string: the chat's phone, a home id). Default: the home, time and slots. */
  seed?: string | null;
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

/** The home as people say it: its name, never its K-code. */
const label = (title: string | null | undefined, _ref: string | null | undefined, lang: Lang): string => title?.trim() || GENERIC_HOME[lang];

const slotsOf = (f: PhraseFacts) => (f.slots ?? []).filter(Boolean).join(" / ");
const when = (f: PhraseFacts) => f.when ?? "";
const hasNext = (f: PhraseFacts) => !!(f.nextHome?.trim() || f.nextRef?.trim());
/** In rep mode a Mkan person comes to the viewing; in free mode (default) the broker meets the tenant alone. */
const repMode = () => process.env.MKAN_VIEWING_MODE?.trim().toLowerCase() === "rep";

const EN: Book = {
  brokerPending: [
    (_f, h) => `Still waiting on the broker for ${h}. I'll tell you as soon as I hear.`,
    (_f, h) => `The broker hasn't replied about ${h} yet. I'll message you when they do.`,
    (_f, h) => `Nothing back yet on ${h}. Brokers usually answer within the day.`,
  ],
  homeTaken: [
    (f, h, n) => (hasNext(f) ? `Sorry, ${h} just went. Closest to what you want now is ${n}. Want to see it?` : `Sorry, ${h} just went. Want me to look for another?`),
    (f, h, n) => (hasNext(f) ? `${h} is gone, sorry. ${n} fits close. Interested?` : `${h} is gone, sorry. Shall I look for something else?`),
    (f, h, n) => (hasNext(f) ? `Ah, ${h} got taken. How about ${n}?` : `Ah, ${h} got taken. I'll look for another if you like.`),
  ],
  followUp: [() => "Hi, it's Mkan. Did any of those homes work for you?", () => "Still looking? I can keep going if none of them was right.", () => "Did any of those catch your eye?"],
  softClose: [() => "No rush at all. Whenever you're ready, write here and we'll pick up.", () => "I'll leave it here for now. Write any time and I'll search again.", () => "All good, no pressure. Message me whenever you want to look again."],
  slotOffer: [(f, h) => `${h} can be seen ${slotsOf(f)}. Which suits you?`, (f, h) => `You could see ${h} ${slotsOf(f)}. Which one works?`, (f, h) => `For ${h}: ${slotsOf(f)}. What works for you?`],
  bookingConfirmed: [
    (f, h) => `Booked: ${h}, ${when(f)}. ${repMode() ? "Someone from Mkan meets you there." : "The broker meets you there."}`,
    (f, h) => `All set for ${h}, ${when(f)}. ${repMode() ? "Someone from Mkan will be there." : "The broker will be there."}`,
    (f, h) => `${h} is booked, ${when(f)}. ${repMode() ? "We'll see you there." : "You'll meet the broker there."}`,
  ],
  reminderDay: [
    (f, h) => `Reminder: ${f.day === "today" ? "today" : "tomorrow"} you're seeing ${h}, ${when(f)}. Still good?`,
    (f, h) => `Still on ${f.day === "today" ? "today" : "tomorrow"} for ${h}, ${when(f)}?`,
    (f, h) => `Quick reminder, ${f.day === "today" ? "today" : "tomorrow"}: ${h}, ${when(f)}. Does it still work for you?`,
  ],
  reminder2h: [(f, h) => `${h} in 2 hours (${when(f)}). Call the broker if you're running late.`, (f, h) => `Heads up: ${h} is in 2 hours, ${when(f)}.`, (f, h) => `${h} at ${when(f)}, in about 2 hours. Tell me if anything changes.`],
  error: [() => "Sorry, that slipped on my side. Can you send it again?", () => "Sorry, I didn't catch that. Mind sending it again?"],
  stopConfirm: [() => "Done, I won't message you again. Send START any time to hear from us.", () => "Okay, no more messages from me. Write START whenever you want to come back."],
  freeViewing: [() => (repMode() ? "Seeing a home with Mkan costs you nothing, and one of us comes along." : "Seeing a home through Mkan costs you nothing."), () => (repMode() ? "The viewing is free for you, and one of us comes with you." : "The viewing is free for you.")],
};

const RW: Book = {
  brokerPending: [
    (_f, h) => `Ndacyategereje umukomisiyoneri wa ${h}. Ako kanya ansubije ndakubwira.`,
    (_f, h) => `Umukomisiyoneri ntarasubiza kuri ${h}. Nasubiza nzakwandikira.`,
    (_f, h) => `Nta gisubizo kuri ${h} haracyaboneka. Abakomisiyoneri basubiza bitarenze umunsi.`,
  ],
  homeTaken: [
    (f, h, n) => (hasNext(f) ? `Mbabarira, ${h} yamaze gufatwa. Iyegereye ibyo ushaka ubu ni ${n}. Wifuza kuyireba?` : `Mbabarira, ${h} yamaze gufatwa. Wifuza ko nkurebera indi?`),
    (f, h, n) => (hasNext(f) ? `${h} yagiye, mbabarira. ${n} irahuye. Urayishaka?` : `${h} yagiye, mbabarira. Nkurebere indi?`),
    (f, h, n) => (hasNext(f) ? `Eh, ${h} yafashwe. ${n} ho bimeze bite?` : `Eh, ${h} yafashwe. Nshobora kugushakira indi niba ubishaka.`),
  ],
  followUp: [() => "Muraho, ni Mkan. Hari inzu muri zo wakunze?", () => "Ugishaka? Nakomeza gushaka niba nta yo wakunze.", () => "Hari iyo wakunze muri zo?"],
  softClose: [() => "Nta cyihutirwa. Nubona ushaka gukomeza, wandikire hano.", () => "Reka mbyihoreze ubu. Wandike igihe cyose nzongera nshake.", () => "Nta kibazo. Wandike igihe wifuza kongera gushaka."],
  slotOffer: [(f, h) => `${h} yareberwa ${slotsOf(f)}. Ni ryari byakunogeye?`, (f, h) => `Wayireba ${slotsOf(f)}. Ni ryari byakubera byiza?`, (f, h) => `${h}: ${slotsOf(f)}. Ni ryari byakunda?`],
  bookingConfirmed: [
    (f, h) => `Byemejwe: ${h}, ${when(f)}. ${repMode() ? "Umuntu wa Mkan arahahurira nawe." : "Umukomisiyoneri arahahurira nawe."}`,
    (f, h) => `${h} yemejwe, ${when(f)}. ${repMode() ? "Umuntu wa Mkan azaba ahari." : "Umukomisiyoneri azaba ahari."}`,
    (f, h) => `${h} yateguwe, ${when(f)}. ${repMode() ? "Turahahurira." : "Muzahurira n'umukomisiyoneri aho."}`,
  ],
  reminderDay: [
    (f, h) => `Wibuke: ${f.day === "today" ? "uyu munsi" : "ejo"} urareba ${h}, ${when(f)}. Biracyakunogeye?`,
    (f, h) => `${f.day === "today" ? "Uyu munsi" : "Ejo"}: biracyakunda kureba ${h}, ${when(f)}?`,
    (f, h) => `Ndakwibutsa ${f.day === "today" ? "uyu munsi" : "ejo"}: ${h}, ${when(f)}. Biracyakunogeye?`,
  ],
  reminder2h: [(f, h) => `${h} mu masaha 2 (${when(f)}). Hamagara umukomisiyoneri nutinda.`, (f, h) => `Wibuke: ${h} mu masaha 2, ${when(f)}.`, (f, h) => `${h} saa ${when(f)}, mu masaha 2 nk'aya. Mbwira niba hari igihindutse.`],
  error: [() => "Mbabarira, hari ikitagenze neza kuri jye. Wongere ukohereze?", () => "Mbabarira, sinabyumvise neza. Wabyongera?"],
  stopConfirm: [() => "Ntabwo nzongera kukwandikira. Wandike START igihe wifuza kongera kutwumva.", () => "Nta butumwa nzongera kukwandikira. Wandike START igihe wifuza kugaruka."],
  freeViewing: [() => (repMode() ? "Kureba inzu hamwe na Mkan ni ubuntu, kandi umwe muri twe azajyana nawe." : "Kureba inzu unyuze kuri Mkan ni ubuntu."), () => (repMode() ? "Gusura ni ubuntu kuri wowe, kandi umwe muri twe azajyana nawe." : "Gusura ni ubuntu kuri wowe.")],
};

const FR: Book = {
  brokerPending: [
    (_f, h) => `Le courtier de ${h} n'a pas encore répondu. Je vous dis dès que j'ai sa réponse.`,
    (_f, h) => `Pas encore de réponse du courtier pour ${h}. Je vous écris dès qu'il répond.`,
    (_f, h) => `Rien pour l'instant sur ${h}. Les courtiers répondent en général dans la journée.`,
  ],
  homeTaken: [
    (f, h, n) => (hasNext(f) ? `Désolé, ${h} vient de partir. Le plus proche de ce que vous cherchez : ${n}. On le visite ?` : `Désolé, ${h} vient de partir. Je vous en cherche un autre ?`),
    (f, h, n) => (hasNext(f) ? `${h} est parti, désolé. ${n} correspond bien. Ça vous dit ?` : `${h} est parti, désolé. Je regarde autre chose ?`),
    (f, h, n) => (hasNext(f) ? `Ah, ${h} est pris. Et ${n} ?` : `Ah, ${h} est pris. Je vous en cherche un autre si vous voulez.`),
  ],
  followUp: [() => "Bonjour, c'est Mkan. L'un de ces logements vous a plu ?", () => "Vous cherchez toujours ? Je continue si aucun ne convenait.", () => "Un de ces logements vous a tapé dans l'œil ?"],
  softClose: [() => "Aucune pression. Quand vous voulez, écrivez ici et on reprend.", () => "Je m'arrête là pour l'instant. Écrivez quand vous voulez, je relance la recherche.", () => "Pas de souci. Écrivez-moi quand vous voulez chercher à nouveau."],
  slotOffer: [(f, h) => `${h} peut se visiter : ${slotsOf(f)}. Quel moment vous convient ?`, (f, h) => `Vous pourriez voir ${h} : ${slotsOf(f)}. Lequel vous arrange ?`, (f, h) => `Pour ${h} : ${slotsOf(f)}. Qu'est-ce qui vous va ?`],
  bookingConfirmed: [
    (f, h) => `C'est confirmé : ${h}, ${when(f)}. ${repMode() ? "Quelqu'un de Mkan vous retrouve sur place." : "Le courtier vous retrouve sur place."}`,
    (f, h) => `C'est calé pour ${h}, ${when(f)}. ${repMode() ? "Quelqu'un de Mkan sera là." : "Le courtier sera là."}`,
    (f, h) => `${h} est réservé, ${when(f)}. ${repMode() ? "On se retrouve là-bas." : "Vous retrouvez le courtier sur place."}`,
  ],
  reminderDay: [
    (f, h) => `Pour rappel : ${f.day === "today" ? "aujourd'hui" : "demain"}, visite de ${h}, ${when(f)}. Toujours d'accord ?`,
    (f, h) => `Toujours partant ${f.day === "today" ? "aujourd'hui" : "demain"} pour ${h}, ${when(f)} ?`,
    (f, h) => `Petit rappel ${f.day === "today" ? "pour aujourd'hui" : "pour demain"} : ${h}, ${when(f)}. Ça tient toujours ?`,
  ],
  reminder2h: [(f, h) => `${h} dans 2 heures (${when(f)}). Appelez le courtier si vous êtes en retard.`, (f, h) => `Attention : ${h} dans 2 heures, ${when(f)}.`, (f, h) => `${h} à ${when(f)}, dans environ 2 heures. Dites-moi si quelque chose change.`],
  error: [() => "Désolé, un souci de mon côté. Pouvez-vous renvoyer votre message ?", () => "Désolé, je n'ai pas bien reçu. Vous pouvez le renvoyer ?"],
  stopConfirm: [() => "C'est noté, je ne vous écrirai plus. Envoyez START quand vous voulez reprendre.", () => "D'accord, plus de messages de ma part. Écrivez START quand vous voulez revenir."],
  freeViewing: [() => (repMode() ? "Visiter avec Mkan est gratuit pour vous, et l'un de nous vous accompagne." : "Visiter via Mkan est gratuit pour vous."), () => (repMode() ? "La visite est gratuite, et l'un de nous vous accompagne." : "La visite est gratuite pour vous.")],
};

const SW: Book = {
  brokerPending: [
    (_f, h) => `Bado nasubiri dalali wa ${h}. Nikipata jibu nitakuambia mara moja.`,
    (_f, h) => `Dalali hajajibu kuhusu ${h}. Akijibu nitakuandikia.`,
    (_f, h) => `Hakuna jibu bado kuhusu ${h}. Madalali huwa wanajibu ndani ya siku.`,
  ],
  homeTaken: [
    (f, h, n) => (hasNext(f) ? `Samahani, ${h} imeshachukuliwa. Iliyo karibu zaidi na unachotaka sasa ni ${n}. Tukaiangalie?` : `Samahani, ${h} imeshachukuliwa. Nikutafutie nyingine?`),
    (f, h, n) => (hasNext(f) ? `${h} imeondoka, samahani. ${n} inafaa karibu. Unaipenda?` : `${h} imeondoka, samahani. Niangalie nyingine?`),
    (f, h, n) => (hasNext(f) ? `Eh, ${h} imechukuliwa. Vipi ${n}?` : `Eh, ${h} imechukuliwa. Nitakutafutia nyingine ukitaka.`),
  ],
  followUp: [() => "Habari, ni Mkan. Kuna nyumba kati ya zile uliyoipenda?", () => "Bado unatafuta? Naweza kuendelea kama hakuna iliyofaa.", () => "Kuna iliyokuvutia kati ya zile?"],
  softClose: [() => "Hakuna haraka. Ukiwa tayari, niandikie hapa tuendelee.", () => "Nasimama hapa kwa sasa. Andika wakati wowote nitatafuta tena.", () => "Sawa, bila presha. Niandikie ukitaka kutafuta tena."],
  slotOffer: [(f, h) => `${h} inaweza kuonekana ${slotsOf(f)}. Ipi inakufaa?`, (f, h) => `Unaweza kuiona ${h} ${slotsOf(f)}. Ipi inafaa?`, (f, h) => `Kwa ${h}: ${slotsOf(f)}. Ipi inakufaa?`],
  bookingConfirmed: [
    (f, h) => `Imethibitishwa: ${h}, ${when(f)}. ${repMode() ? "Mtu wa Mkan atakutana nawe hapo." : "Dalali atakutana nawe hapo."}`,
    (f, h) => `Imepangwa: ${h}, ${when(f)}. ${repMode() ? "Mtu wa Mkan atakuwepo." : "Dalali atakuwepo."}`,
    (f, h) => `${h} imewekwa, ${when(f)}. ${repMode() ? "Tutaonana hapo." : "Utakutana na dalali hapo."}`,
  ],
  reminderDay: [
    (f, h) => `Kumbusho: ${f.day === "today" ? "leo" : "kesho"} unaiona ${h}, ${when(f)}. Bado inakufaa?`,
    (f, h) => `Bado upo ${f.day === "today" ? "leo" : "kesho"} kwa ${h}, ${when(f)}?`,
    (f, h) => `Kumbusho ${f.day === "today" ? "la leo" : "la kesho"}: ${h}, ${when(f)}. Bado inakufaa?`,
  ],
  reminder2h: [(f, h) => `${h} baada ya saa 2 (${when(f)}). Mpigie dalali ukichelewa.`, (f, h) => `Kumbuka: ${h} baada ya saa 2, ${when(f)}.`, (f, h) => `${h} saa ${when(f)}, baada ya saa 2 hivi. Niambie kama kuna mabadiliko.`],
  error: [() => "Samahani, kuna hitilafu upande wangu. Unaweza kutuma tena?", () => "Samahani, sikupata vizuri. Unaweza kutuma tena?"],
  stopConfirm: [() => "Sawa, sitakutumia ujumbe tena. Tuma START wakati wowote ukitaka kurudi.", () => "Sawa, hakuna ujumbe zaidi kutoka kwangu. Andika START ukitaka kurudi."],
  freeViewing: [() => (repMode() ? "Kuona nyumba na Mkan ni bure kwako, na mmoja wetu ataenda nawe." : "Kuona nyumba kupitia Mkan ni bure kwako."), () => (repMode() ? "Kuiona ni bure kwako, na mmoja wetu ataenda nawe." : "Kuiona ni bure kwako.")],
};

const AR: Book = {
  brokerPending: [
    (_f, h) => `ما زلت أنتظر ردّ وسيط ${h}. أخبرك فور وصول الرد.`,
    (_f, h) => `الوسيط لم يردّ بعد بخصوص ${h}. أكتب لك أول ما يردّ.`,
    (_f, h) => `لا ردّ بعد بخصوص ${h}. الوسطاء عادةً يردّون خلال اليوم.`,
  ],
  homeTaken: [
    (f, h, n) => (hasNext(f) ? `للأسف ${h} انحجز للتو. أقرب خيار لطلبك الآن: ${n}. نرتّب معاينته؟` : `للأسف ${h} انحجز للتو. تحب أدوّر لك على غيره؟`),
    (f, h, n) => (hasNext(f) ? `${h} راح، آسف. ${n} قريب من طلبك. يناسبك؟` : `${h} راح، آسف. أبحث لك عن غيره؟`),
    (f, h, n) => (hasNext(f) ? `${h} انأخذ للأسف. وش رأيك في ${n}؟` : `${h} انأخذ للأسف. أدوّر لك على غيره إن حبيت.`),
  ],
  followUp: [() => "مرحبًا، معك مكان. هل أعجبك أحد هذه البيوت؟", () => "ما زلت تبحث؟ أكمل البحث إن لم يناسبك أي منها.", () => "هل لفت نظرك أحد هذه البيوت؟"],
  softClose: [() => "ولا يهمك، خذ وقتك. وقت ما تحب اكتب لي هنا ونكمل.", () => "أتوقف هنا الآن. اكتب لي في أي وقت وأبحث من جديد.", () => "تمام، بلا استعجال. اكتب لي متى أردت البحث مرة ثانية."],
  slotOffer: [(f, h) => `يمكن معاينة ${h}: ${slotsOf(f)}. أي وقت يناسبك؟`, (f, h) => `تقدر تشوف ${h} ${slotsOf(f)}. أيهما يناسبك؟`, (f, h) => `بخصوص ${h}: ${slotsOf(f)}. أيهما أنسب لك؟`],
  bookingConfirmed: [
    (f, h) => `تم الحجز: ${h}، ${when(f)}. ${repMode() ? "شخص من مكان يقابلك هناك." : "الوسيط يقابلك هناك."}`,
    (f, h) => `تم الترتيب: ${h}، ${when(f)}. ${repMode() ? "سيكون معك شخص من مكان." : "الوسيط سيكون هناك."}`,
    (f, h) => `${h} محجوز، ${when(f)}. ${repMode() ? "نراك هناك." : "ستقابل الوسيط هناك."}`,
  ],
  reminderDay: [
    (f, h) => `تذكير: ${f.day === "today" ? "اليوم" : "غدًا"} معاينة ${h}، ${when(f)}. هل ما زال مناسبًا؟`,
    (f, h) => `${f.day === "today" ? "اليوم" : "غدًا"}: معاينة ${h}، ${when(f)}. هل الموعد مناسب لك؟`,
    (f, h) => `تذكير سريع ${f.day === "today" ? "لليوم" : "لغدٍ"}: ${h}، ${when(f)}. هل ما زال يناسبك؟`,
  ],
  reminder2h: [(f, h) => `${h} بعد ساعتين (${when(f)}). اتصل بالوسيط إن تأخرت.`, (f, h) => `تنبيه: ${h} بعد ساعتين، ${when(f)}.`, (f, h) => `${h} الساعة ${when(f)}، بعد ساعتين تقريبًا. أخبرني إن تغيّر شيء.`],
  error: [() => "عذرًا، حصل خلل من جهتي. ممكن ترسل رسالتك مرة ثانية؟", () => "عذرًا، لم تصلني جيدًا. ممكن تعيدها؟"],
  stopConfirm: [() => "تمام، لن أراسلك بعد الآن. أرسل START متى أردت العودة.", () => "حاضر، لا رسائل بعد الآن. اكتب START متى أردت أن ترجع."],
  freeViewing: [() => (repMode() ? "المعاينة مع مكان مجانية لك، ويرافقك واحد منا." : "المعاينة عبر مكان مجانية لك."), () => (repMode() ? "المعاينة مجانية، ويرافقك واحد منا." : "المعاينة مجانية لك.")],
};

const BOOK: Record<Lang, Book> = { en: EN, rw: RW, fr: FR, sw: SW, ar: AR };

/** How many wordings a kind has (the same in every language, so a second one never repeats the first). */
export const phraseVariants = (kind: PhraseKind): number => EN[kind].length;

/** A stable number from a string (the seed), the same on every run. */
export function seedNumber(seed: string): number {
  // FNV-1a then a final avalanche: seeds that differ in one character land on different variants (the old 31-multiplier hash did not).
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return h >>> 0;
}

/**
 * The line for a kind in a language. The wording is the seed's (`facts.seed`, else the home / time / slots, so two
 * different homes read differently and the same one reads the same); `variant` then steps to another wording (wraps),
 * which is how a follow-up never repeats the one before. Unknown language reads English.
 */
export function phrase(kind: PhraseKind, lang: Lang, facts: PhraseFacts = {}, variant = 0): string {
  const l: Lang = isLang(lang) ? lang : "en";
  const fns = BOOK[l][kind];
  const seed = facts.seed ?? [kind, facts.home ?? facts.ref ?? "", facts.when ?? "", (facts.slots ?? []).join(",")].join("|");
  const i = (seedNumber(seed) + variant) % fns.length;
  const fn = fns[((i % fns.length) + fns.length) % fns.length]!;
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
export const isFreeViewingLine = (text: string): boolean => (Object.keys(BOOK) as Lang[]).some((l) => BOOK[l].freeViewing.some((_, i) => text.includes(phrase("freeViewing", l, {}, i)))) || (FREE_VIEWING_RE.test(text) && /viewing|kureba|gusura|visit|معاينة|kuona|kuiona/i.test(text));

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
  /** False while only the area is known: the tenant is asked to wait for the place before leaving (meet-words-pure.ts). */
  exact?: boolean;
}

const whoFree = (m: FreeMeet): string => [m.broker?.trim(), m.phone?.trim()].filter(Boolean).join(" ");

/**
 * The booking confirmation when the broker meets the tenant alone: names the broker (name + number) and the meeting
 * point; no Mkan person, no fee, no terms. Five languages, deterministic.
 */
export function freeBookingConfirmed(lang: Lang, m: FreeMeet): string {
  const who = whoFree(m);
  const at = m.where ? ` · ${m.where}` : "";
  if (m.exact === false) return `${freeBookedPending(lang, m, who, at)} ${waitForPlaceLine(lang)}`;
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

/** The booking while the exact place is still missing: the time and the broker, and (added by the caller) the wait for the place. */
function freeBookedPending(lang: Lang, m: FreeMeet, who: string, at: string): string {
  switch (lang) {
    case "ar":
      return `تم حجز المعاينة: «${m.title}»، ${m.label}${at}.${who ? ` الوسيط: ${who}.` : ""}`;
    case "rw":
      return `Gusura byanditswe: "${m.title}", ${m.label}${at}.${who ? ` Komisiyoneri: ${who}.` : ""}`;
    case "fr":
      return `Visite réservée : « ${m.title} », ${m.label}${at}.${who ? ` Le courtier : ${who}.` : ""}`;
    case "sw":
      return `Ziara imewekwa: "${m.title}", ${m.label}${at}.${who ? ` Dalali: ${who}.` : ""}`;
    default:
      return `Viewing booked: "${m.title}", ${m.label}${at}.${who ? ` The broker: ${who}.` : ""}`;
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

/**
 * Day 7 after the viewing: did they take it? A plain question, no "reply 1 / 2" (Track E). A bare 1 / 2 still reads,
 * and so do yes / no / "I took it" / "not yet" in every language (deal-pure.ts readAfterViewing).
 */
export function tookItAsk(lang: Lang, title: string): string {
  const v = seedNumber(title) % 2;
  switch (lang) {
    case "ar":
      return v ? `مرحبًا، هل أخذت «${title}» في النهاية؟` : `هلا، وش صار مع «${title}»؟ هل أخذتها؟`;
    case "rw":
      return v ? `Muraho, wafashe "${title}" amaherezo?` : `Muraho, byagenze bite kuri "${title}"? Wayifashe?`;
    case "fr":
      return v ? `Bonjour, vous avez finalement pris « ${title} » ?` : `Bonjour, alors, « ${title} », c'est pris ?`;
    case "sw":
      return v ? `Habari, uliichukua "${title}" mwishowe?` : `Habari, ilikuwaje na "${title}"? Uliichukua?`;
    default:
      return v ? `Hi, did you end up taking "${title}"?` : `Hey, how did it go with "${title}"? Did you take it?`;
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
