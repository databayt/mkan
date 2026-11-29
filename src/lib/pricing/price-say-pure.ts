/**
 * What a price check may SAY — pure, no model, no network. The model is wide (80% range about x0.48 to
 * x2.07, MdAPE ~31%, docs/pricing.md): so a tenant only ever hears a RANGE with the number of homes behind
 * it, never "worth X". Every number here comes from the check; the chat guard (driver-pure.ts) then lets
 * the model repeat only these numbers.
 *
 *   "150k is fair: similar homes nearby rent 90k-180k (10 homes)."
 *
 * The estimate itself is deliberately not exposed to the chat. Verdict words by z (predict-pure.ts):
 * good_deal (below the 80% range), fair (inside), above (over). `tooGood` is a reason to ask the broker,
 * never a deal.
 */
import type { Lang } from "@/components/agent/language";
import type { Verdict } from "./predict-pure";

export interface SayCheck {
  low: number;
  high: number;
  /** Comparable homes behind the range (0 = the area model alone). */
  n: number;
  verdict: Verdict | null;
  tooGood?: boolean;
  /** The price judged (RWF a month), when the tenant or the home gave one. */
  price?: number | null;
}

/** Smallest step a range is rounded to: 5k under 100k, 10k above, so "90k-180k" and never "91,347". */
const stepFor = (x: number) => (x < 100_000 ? 5_000 : 10_000);

/** The check's range, rounded outward (low down, high up) to a step people text. */
export function roundRange(low: number, high: number): { low: number; high: number } {
  const l = Math.max(0, Math.floor(low / stepFor(low)) * stepFor(low));
  const h = Math.ceil(high / stepFor(high)) * stepFor(high);
  return { low: l, high: Math.max(h, l) };
}

/** "150k" for a round thousand, the full figure otherwise: the way a rent is texted. */
export const kText = (n: number): string => (Math.round(n) % 1000 === 0 ? `${Math.round(n) / 1000}k` : Math.round(n).toLocaleString("en-US"));

export const rangeText = (low: number, high: number): string => `${kText(low)}-${kText(high)}`;

/** Fewer homes than this and the check says "homes like this in the area", not "similar homes nearby (n)". */
export const MIN_SAY_COMPS = 3;

type Key = "good_deal" | "fair" | "above" | "none" | "tooGood" | "areaOnly" | "areaOnlyPrice";
type Fn = (v: { price: string; range: string; n: number }) => string;

const BOOK: Record<Lang, Record<Key, Fn>> = {
  en: {
    good_deal: (v) => `${v.price} is a good price: similar homes nearby rent ${v.range} (${v.n} homes).`,
    fair: (v) => `${v.price} is fair: similar homes nearby rent ${v.range} (${v.n} homes).`,
    above: (v) => `${v.price} is on the high side: similar homes nearby rent ${v.range} (${v.n} homes).`,
    none: (v) => `Similar homes nearby rent ${v.range} (${v.n} homes).`,
    tooGood: (v) => `${v.price} is far below similar homes nearby (${v.range}). Ask the broker why before you go.`,
    areaOnly: (v) => `Homes like this in the area usually rent ${v.range}.`,
    areaOnlyPrice: (v) => `${v.price}: homes like this in the area usually rent ${v.range}.`,
  },
  rw: {
    good_deal: (v) => `${v.price} ni igiciro cyiza: amazu asa nayo hafi akodeshwa ${v.range} (amazu ${v.n}).`,
    fair: (v) => `${v.price} ni igiciro gikwiye: amazu asa nayo hafi akodeshwa ${v.range} (amazu ${v.n}).`,
    above: (v) => `${v.price} iri hejuru: amazu asa nayo hafi akodeshwa ${v.range} (amazu ${v.n}).`,
    none: (v) => `Amazu asa nayo hafi akodeshwa ${v.range} (amazu ${v.n}).`,
    tooGood: (v) => `${v.price} iri hasi cyane ugereranyije n'amazu asa nayo hafi (${v.range}). Baza broker impamvu mbere yo kujyayo.`,
    areaOnly: (v) => `Amazu nk'iyi muri ako gace akenshi akodeshwa ${v.range}.`,
    areaOnlyPrice: (v) => `${v.price}: amazu nk'iyi muri ako gace akenshi akodeshwa ${v.range}.`,
  },
  fr: {
    good_deal: (v) => `${v.price} est un bon prix : les logements comparables à proximité se louent ${v.range} (${v.n} logements).`,
    fair: (v) => `${v.price} est correct : les logements comparables à proximité se louent ${v.range} (${v.n} logements).`,
    above: (v) => `${v.price} est plutôt élevé : les logements comparables à proximité se louent ${v.range} (${v.n} logements).`,
    none: (v) => `Les logements comparables à proximité se louent ${v.range} (${v.n} logements).`,
    tooGood: (v) => `${v.price} est bien en dessous des logements comparables à proximité (${v.range}). Demandez au courtier pourquoi avant d'y aller.`,
    areaOnly: (v) => `Les logements comme celui-ci dans le quartier se louent en général ${v.range}.`,
    areaOnlyPrice: (v) => `${v.price} : les logements comme celui-ci dans le quartier se louent en général ${v.range}.`,
  },
  sw: {
    good_deal: (v) => `${v.price} ni bei nzuri: nyumba zinazofanana karibu zinapangishwa ${v.range} (nyumba ${v.n}).`,
    fair: (v) => `${v.price} ni bei ya haki: nyumba zinazofanana karibu zinapangishwa ${v.range} (nyumba ${v.n}).`,
    above: (v) => `${v.price} ni juu kidogo: nyumba zinazofanana karibu zinapangishwa ${v.range} (nyumba ${v.n}).`,
    none: (v) => `Nyumba zinazofanana karibu zinapangishwa ${v.range} (nyumba ${v.n}).`,
    tooGood: (v) => `${v.price} ni ya chini sana kuliko nyumba zinazofanana karibu (${v.range}). Muulize dalali kwa nini kabla ya kwenda.`,
    areaOnly: (v) => `Nyumba kama hii katika eneo hili kwa kawaida hupangishwa ${v.range}.`,
    areaOnlyPrice: (v) => `${v.price}: nyumba kama hii katika eneo hili kwa kawaida hupangishwa ${v.range}.`,
  },
  ar: {
    good_deal: (v) => `${v.price} سعر جيد: البيوت المشابهة القريبة تُؤجَّر بين ${v.range} (${v.n} بيوت).`,
    fair: (v) => `${v.price} سعر معقول: البيوت المشابهة القريبة تُؤجَّر بين ${v.range} (${v.n} بيوت).`,
    above: (v) => `${v.price} أعلى قليلاً: البيوت المشابهة القريبة تُؤجَّر بين ${v.range} (${v.n} بيوت).`,
    none: (v) => `البيوت المشابهة القريبة تُؤجَّر بين ${v.range} (${v.n} بيوت).`,
    tooGood: (v) => `${v.price} أقل بكثير من البيوت المشابهة القريبة (${v.range}). اسأل السمسار عن السبب قبل أن تذهب.`,
    areaOnly: (v) => `البيوت المشابهة في هذه المنطقة تُؤجَّر عادةً بين ${v.range}.`,
    areaOnlyPrice: (v) => `${v.price}: البيوت المشابهة في هذه المنطقة تُؤجَّر عادةً بين ${v.range}.`,
  },
};

/** Whether the check carries enough to speak: a real, ordered range. */
export const canSay = (c: Pick<SayCheck, "low" | "high">): boolean => Number.isFinite(c.low) && Number.isFinite(c.high) && c.low > 0 && c.high >= c.low;

/** Whether a verdict may be called "a good price for the area" in a reason: good_deal only, never the too-good-to-be-true tail. */
export const isGoodPrice = (c: Pick<SayCheck, "verdict" | "tooGood">): boolean => c.verdict === "good_deal" && !c.tooGood;

/** The one line, in the person's language: verdict + range + n. Null when the check cannot speak. */
export function priceLine(lang: Lang, c: SayCheck): string | null {
  if (!canSay(c)) return null;
  const book = BOOK[lang] ?? BOOK.en;
  const r = roundRange(c.low, c.high);
  const v = { price: c.price ? kText(c.price) : "", range: rangeText(r.low, r.high), n: c.n };
  const comps = c.n >= MIN_SAY_COMPS;
  if (!comps) return c.price ? book.areaOnlyPrice(v) : book.areaOnly(v);
  if (c.tooGood && c.price) return book.tooGood(v);
  if (!c.price || !c.verdict) return book.none(v);
  return book[c.verdict](v);
}
