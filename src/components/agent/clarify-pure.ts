/**
 * One clarifying turn, the Claude way (2026-11-30): a short GUESS of what the person wants and ONE question about the
 * single most result-changing open field, with two or three short options to tap or type. Never a form, never two
 * questions.
 *
 *   "Sounds like a 2-bed in Kicukiro — around 200K, 300K or 500K a month?"
 *
 * Pure. The driver puts the result in its state as `suggestedAsk` (the model words it in the person's own register,
 * the guard enforces one question), and the rules lane can send it as it is. What the guess rests on is what the person
 * said, plus what a pinned home implies (carry-pure.ts). A pinned home's rent is only ever worded as a guess.
 */
import type { Assumed } from "./carry-pure";
import type { Lang } from "./language";
import type { Requirements } from "./requirements";

export type AskField = "budget" | "area" | "size" | "type";

const DISTRICTS = ["GASABO", "KICUKIRO", "NYARUGENGE"] as const;
const DISTRICT_LABEL: Record<Lang, Record<(typeof DISTRICTS)[number], string>> = {
  en: { GASABO: "Gasabo", KICUKIRO: "Kicukiro", NYARUGENGE: "Nyarugenge" },
  rw: { GASABO: "Gasabo", KICUKIRO: "Kicukiro", NYARUGENGE: "Nyarugenge" },
  fr: { GASABO: "Gasabo", KICUKIRO: "Kicukiro", NYARUGENGE: "Nyarugenge" },
  sw: { GASABO: "Gasabo", KICUKIRO: "Kicukiro", NYARUGENGE: "Nyarugenge" },
  ar: { GASABO: "غاسابو", KICUKIRO: "كيكيرو", NYARUGENGE: "نياروغينغي" },
};
const OR: Record<Lang, string> = { en: "or", rw: "cyangwa", fr: "ou", sw: "au", ar: "أو" };

const k = (n: number) => (n >= 1_000_000 ? `${Math.round(n / 100_000) / 10}M` : `${Math.round(n / 1000)}K`);
const list = (items: string[], lang: Lang) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ${OR[lang]} ${items[items.length - 1]}`);

/** The single open field that changes the results most: budget, then area, then size, then type. Null when none is open. */
export function nextAskField(r: Requirements): AskField | null {
  if (!r.maxPrice) return "budget";
  if (!r.district && !r.neighbourhood && !r.neighbourhoods?.length && !r.near && !r.area) return "area";
  if (r.bedrooms == null) return "size";
  if (!r.homeType) return "type";
  return null;
}

const SIZE = (n: number, lang: Lang): string => {
  if (n === 0) return { en: "a studio", rw: "studio", fr: "un studio", sw: "studio", ar: "استوديو" }[lang];
  return { en: `a ${n}-bed`, rw: `inzu y'ibyumba ${n}`, fr: `un ${n} chambre${n > 1 ? "s" : ""}`, sw: `nyumba ya vyumba ${n}`, ar: `شقة ${n === 1 ? "بغرفة" : n === 2 ? "بغرفتين" : `بـ ${n} غرف`}` }[lang];
};
const IN = (place: string, lang: Lang) => ({ en: `in ${place}`, rw: `i ${place}`, fr: `à ${place}`, sw: `${place}`, ar: `في ${place}` })[lang];
const AROUND = (band: number, lang: Lang) => ({ en: `around ${k(band)}`, rw: `hafi ya ${k(band)}`, fr: `autour de ${k(band)}`, sw: `karibu ${k(band)}`, ar: `بحدود ${k(band)}` })[lang];
const SOUNDS: Record<Lang, string> = { en: "Sounds like", rw: "Ndabona ushaka", fr: "On dirait", sw: "Inaonekana unataka", ar: "يبدو أنك تريد" };
/** The budget question, plain (Track E fix round): never a three-figure menu. The price in the home's line does the rest. */
export const BUDGET_PLAIN: Record<Lang, string> = {
  en: "What's your budget roughly each month",
  rw: "Ni amafaranga angahe uteganya ku kwezi, mu by'ukuri",
  fr: "C'est quoi votre budget à peu près par mois",
  sw: "Bajeti yako ni takriban kiasi gani kwa mwezi",
  ar: "كم ميزانيتك تقريباً في الشهر",
};
const Q: Record<Exclude<AskField, "budget">, Record<Lang, string>> = {
  area: { en: "which area", rw: "ni muuhe karere", fr: "quel quartier", sw: "eneo gani", ar: "أي منطقة" },
  size: { en: "how many bedrooms", rw: "ibyumba bingahe", fr: "combien de chambres", sw: "vyumba vingapi", ar: "كم غرفة" },
  type: { en: "what kind of home", rw: "ubwoko bw'inzu", fr: "quel type de logement", sw: "aina gani ya nyumba", ar: "أي نوع" },
};
const TYPE_OPT: Record<Lang, string[]> = {
  en: ["an apartment", "a house", "a room"],
  rw: ["apartment", "inzu", "icyumba"],
  fr: ["un appartement", "une maison", "une chambre"],
  sw: ["apartment", "nyumba", "chumba"],
  ar: ["شقة", "بيت", "غرفة"],
};

/** The options for one field: a pinned home's area leads the districts; budget options centre on its rent band. */
export function askOptions(field: AskField, r: Requirements, assumed: Assumed | null, lang: Lang): string[] {
  if (field === "area") {
    const lead = (assumed?.district ?? r.district ?? "").toUpperCase();
    const order = [...DISTRICTS].sort((a, b) => Number(b === lead) - Number(a === lead));
    return order.map((d) => DISTRICT_LABEL[lang][d]);
  }
  if (field === "budget") {
    const band = assumed?.rentBand;
    const [lo, hi] = band ?? [150_000, 500_000];
    const mid = Math.round((lo + hi) / 2 / 10_000) * 10_000;
    return [lo, mid, hi].map(k);
  }
  if (field === "size") {
    const around = assumed?.bedrooms ?? r.bedrooms;
    return (around != null && around > 0 ? [Math.max(1, around - 1), around, around + 1] : [1, 2, 3]).map((n) => (lang === "ar" ? String(n) : `${n}`));
  }
  return TYPE_OPT[lang];
}

/** What is already known, as the guess's own words: size, then place, then (when it is not the question) the rent. */
function guessBits(r: Requirements, assumed: Assumed | null, field: AskField, lang: Lang): string {
  const bits: string[] = [];
  const beds = r.bedrooms ?? assumed?.bedrooms;
  if (beds != null) bits.push(SIZE(beds, lang));
  const place = r.neighbourhood ?? assumed?.neighbourhood ?? (r.district || assumed?.district ? DISTRICT_LABEL[lang][(r.district ?? assumed!.district!).toUpperCase() as (typeof DISTRICTS)[number]] : null);
  if (place) bits.push(IN(place, lang));
  const band = assumed?.rentBand;
  if (field !== "budget" && band) bits.push(AROUND(Math.round((band[0] + band[1]) / 2 / 10_000) * 10_000, lang));
  return bits.join(" ");
}

export interface AskTurn {
  field: AskField;
  options: string[];
  /** The guess alone ("a 2-bed in Kicukiro"), or "" when nothing is known yet. */
  guess: string;
  /** The whole turn: the guess and ONE question with its options. */
  text: string;
}

/** One guess and one question for what is still open; null when the brief is complete enough to search. */
export function clarifyTurn(r: Requirements, assumed: Assumed | null, lang: Lang): AskTurn | null {
  const field = nextAskField(r);
  if (!field) return null;
  const options = field === "budget" ? [] : askOptions(field, r, assumed, lang);
  const guess = guessBits(r, assumed, field, lang);
  const question =
    field === "budget"
      ? BUDGET_PLAIN[lang]
      : `${Q[field][lang]}: ${list(options, lang)}`;
  const mark = lang === "ar" ? "؟" : "?";
  const text = guess ? (field === "budget" ? `${SOUNDS[lang]} ${guess}. ${question}${mark}` : `${SOUNDS[lang]} ${guess} — ${question}${mark}`) : `${question[0]!.toUpperCase()}${question.slice(1)}${mark}`;
  return { field, options, guess, text };
}
