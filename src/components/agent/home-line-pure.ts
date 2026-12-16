/**
 * The line that goes with a home, built in code (Track E, 2026-12-09): "This one in Kicukiro, 3 bedrooms, 200k. Want to
 * see it?" Money is code (README rule), so the area, the size and the rent come from the home itself, never from the
 * model; the wording is picked by a seed (the chat's phone + the home) so a chat reads differently from the next and a
 * test reads the same every run. Five languages. No K-code, no number list, no bold, no link.
 */
import { districtName } from "@/lib/geo/rwanda-places";
import { zoneLabel } from "@/lib/geo/kigali-zones";
import type { Lang } from "./language";
import { seedNumber } from "./phrasebook-pure";
import type { ShortlistItem } from "./types";

export interface HomeFacts {
  area: string | null;
  bedrooms: number | null;
  type: "apartment" | "house" | "room" | null;
  /** Monthly rent in RWF. */
  rent: number | null;
}

/** "200k", "1.2M": how a rent is texted in Kigali. */
export const rentWord = (n: number): string => (n >= 1_000_000 ? `${Number((n / 1_000_000).toFixed(1))}M` : `${Math.round(n / 1000)}k`);

const panel = (l: Lang): "en" | "ar" | "rw" | "fr" => (l === "ar" || l === "rw" || l === "fr" ? l : "en");

export function homeFacts(item: ShortlistItem, lang: Lang): HomeFacts {
  const zone = zoneLabel(item.zone, panel(lang));
  const area = zone || (item.district ? districtName(item.district.toUpperCase(), panel(lang)) || item.district : null);
  return { area: area || null, bedrooms: item.bedrooms, type: item.homeType ?? null, rent: item.rentPeriod === "MONTHLY" || item.cost.period === "month" ? Math.round(item.cost.headline) : null };
}

/** The size in words: "3 bedrooms", "a studio", "a room". Null when the ad does not say. */
function sizeWord(f: HomeFacts, lang: Lang): string | null {
  const n = f.bedrooms;
  if (f.type === "room" && (n == null || n <= 1)) return { en: "a room", rw: "icyumba kimwe", fr: "une chambre", sw: "chumba kimoja", ar: "غرفة" }[lang];
  if (n == null) return null;
  if (n === 0) return { en: "a studio", rw: "studio", fr: "un studio", sw: "studio", ar: "استوديو" }[lang];
  switch (lang) {
    case "rw":
      return n === 1 ? "icyumba 1 n'salon" : `ibyumba ${n}`;
    case "fr":
      return `${n} chambre${n > 1 ? "s" : ""}`;
    case "sw":
      return `vyumba ${n}`;
    case "ar":
      return n === 1 ? "غرفة نوم" : `${n} غرف نوم`;
    default:
      return `${n} bedroom${n > 1 ? "s" : ""}`;
  }
}

/** "Kicukiro, 3 bedrooms, 200k" in the order people say it. */
export function homeSummary(f: HomeFacts, lang: Lang, preposition = true): string {
  const at = f.area ? (preposition ? `${{ en: "in", rw: "i", fr: "à", sw: "eneo la", ar: "في" }[lang]} ${f.area}` : f.area) : null;
  return [at, sizeWord(f, lang), f.rent != null ? rentWord(f.rent) : null].filter(Boolean).join(", ");
}

export type HomeAsk = "first" | "another";

const FIRST: Record<Lang, ((s: string, f: HomeFacts) => string)[]> = {
  en: [(s) => `This one ${s}. Want to see it?`, (s) => `Found one ${s}. Shall we go and see it?`, (s) => `How about this one ${s}? I can set up a viewing.`],
  rw: [(s) => `Iyi nzu ${s}. Wifuza kuyireba?`, (s) => `Nayibonye ${s}. Tuyisure?`, (s) => `Iyi se ${s}? Nshobora kuguteguriza gusura.`],
  fr: [(s) => `Celui-ci ${s}. Vous voulez le visiter ?`, (s) => `J'en ai un ${s}. On va le voir ?`, (s) => `Et celui-là ${s} ? Je peux organiser une visite.`],
  sw: [(s) => `Hii hapa ${s}. Ungependa kuiona?`, (s) => `Nimepata moja ${s}. Tuende kuiona?`, (s) => `Vipi hii ${s}? Naweza kupanga kuiona.`],
  ar: [(s) => `هذا البيت ${s}. تحب تشوفه؟`, (s) => `لقيت واحد ${s}. نروح نشوفه؟`, (s) => `وش رأيك في هذا ${s}؟ أقدر أرتب لك معاينة.`],
};
const ANOTHER: Record<Lang, ((s: string, f: HomeFacts) => string)[]> = {
  en: [(s) => `Another one ${s}. Better?`, (s) => `Then this one ${s}. What do you think?`, (s) => `Okay, try this one ${s}.`],
  rw: [(s) => `Indi ${s}. Iyi irabaye?`, (s) => `Reba iyi ${s}. Wabibonye ute?`, (s) => `Sawa, iyi ${s}.`],
  fr: [(s) => `Un autre ${s}. Mieux ?`, (s) => `Alors celui-ci ${s}. Ça donne quoi ?`, (s) => `D'accord, essayez celui-ci ${s}.`],
  sw: [(s) => `Nyingine ${s}. Ni bora zaidi?`, (s) => `Basi hii ${s}. Unaonaje?`, (s) => `Sawa, jaribu hii ${s}.`],
  ar: [(s) => `واحد ثاني ${s}. أحسن؟`, (s) => `طيب هذا ${s}. وش رأيك؟`, (s) => `تمام، جرّب هذا ${s}.`],
};

/** The one line for one home. `seed`: the chat's phone, so two chats read differently and a test reads the same. */
export function homeSentence(item: ShortlistItem, lang: Lang, seed: string, ask: HomeAsk = "first"): string {
  const f = homeFacts(item, lang);
  const book = (ask === "first" ? FIRST : ANOTHER)[lang] ?? FIRST.en;
  return book[seedNumber(`${seed}|${item.id}|${ask}`) % book.length]!(homeSummary(f, lang), f);
}

/** The last move: two or three homes in one short line, each said the way it is texted. */
export function homesBatchSentence(items: readonly ShortlistItem[], lang: Lang): string {
  const parts = items.map((i) => homeSummary(homeFacts(i, lang), lang, false));
  const list = parts.join(lang === "ar" ? " ، " : " / ");
  switch (lang) {
    case "rw":
      return `Izi zirahuye cyane: ${list}. Iyihe wakunze?`;
    case "fr":
      return `Ceux-là collent le mieux : ${list}. Lequel vous plaît ?`;
    case "sw":
      return `Hizi zinafaa zaidi: ${list}. Ipi umeipenda?`;
    case "ar":
      return `هذي الأقرب لطلبك: ${list}. أيهم أعجبك؟`;
    default:
      return `These fit best: ${list}. Which one do you like?`;
  }
}

/** How many homes the first answer sends, and the most the last move may send (Track E). */
export const FIRST_SHOW = 1;
export const LAST_MOVE_SHOW = 3;
/** A tenant who has seen this many homes and picked none gets the batch, once, before the soft close. */
export const BATCH_AFTER_SHOWN = 3;

/** How many homes `show_homes` may send now: one, until the asks keep going nowhere. */
export const showCap = (shownSoFar: number, picked: boolean): number => (!picked && shownSoFar >= BATCH_AFTER_SHOWN ? LAST_MOVE_SHOW : FIRST_SHOW);
