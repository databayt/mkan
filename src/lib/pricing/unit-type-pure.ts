/**
 * Unit type from the ad's words, not from `propertyType` (K6972, "1-room house with bathroom in
 * Gikondo", 70k, is stored as Villa). A rule table over title and description, English / Kinyarwanda /
 * French, first match wins:
 *
 *   room_salon  a room plus a sitting room ("icyumba na salon", "chambre salon", "room and parlour")
 *   studio      "studio"
 *   room        one self-contained / single room ("icyumba", "chambre", "1-room house")
 *   villa       "villa", "mansion", "maison de luxe" with 3+ bedrooms
 *   apartment   "apartment", "appartement", "flat", "penthouse"
 *   house       "house", "inzu", "maison", "duplex", "bungalow", "home", own gate / compound
 *
 * The title decides; the description is read only for the strong phrases (a description says "living
 * room" and "bedroom" everywhere); `propertyType` and the bedroom count are the last resort.
 * Pure, so the Mac scripts and the Worker share it.
 */

export const UNIT_TYPES = ["room", "room_salon", "studio", "apartment", "house", "villa"] as const;
export type UnitType = (typeof UNIT_TYPES)[number];

export interface UnitTypeInput {
  title?: string | null;
  description?: string | null;
  propertyType?: string | null;
  bedrooms?: number | null;
}

export interface UnitTypeResult {
  type: UnitType;
  /** Which rule fired — `title:room`, `description:room_salon`, `propertyType`, `beds`. */
  rule: string;
}

const norm = (s: string | null | undefined): string =>
  (s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[‐-―]/g, "-")
    .replace(/\s+/g, " ")
    .trim();

/** "icyumba na salon", "room and sitting room", "chambre salon", "1 room + parlour". */
const ROOM_SALON =
  /\b(?:icyumba|room|chambre|bedroom)\s*(?:na|and|\+|&|with|et|-)?\s*(?:a\s+)?(?:salon|sitting\s*room|parlou?r|living\s*room)\b|\bchambre[- ]salon\b/;
/** A single room, self-contained or not. */
const ROOM_STRONG =
  /\b(?:self[- ]?contained|single|one|1|private|furnished|ensuite|en[- ]suite)\s+(?:self[- ]?contained\s+)?(?:room|bedsit(?:ter)?)\b|\bsingle\s+self[- ]?contained\b|\bself[- ]?contained\s+room\b|\bicyumba\b|\bchambre\b|\bbedsit(?:ter)?\b|\b1[- ]room\b|\bone[- ]room\b|\broom\s+(?:in|for rent)\b|\b1[- ]bedroom\s+room\b/;
const STUDIO = /\bstudios?\b/;
const VILLA = /\bvilla\b|\bmansion\b|\bmaison de luxe\b|\bvilla\b/;
const APARTMENT = /\bapartments?\b|\bappartements?\b|\bflats?\b|\bpenthouse\b|\bcondo(?:minium)?\b/;
const HOUSE = /\bhouses?\b|\bhomes?\b|\binzu\b|\bmaison\b|\bduplex\b|\bbungalow\b|\btownhouse\b|\bcompound\b|\bstandalone\b|\bstand-alone\b|\bown gate\b/;
/** "2-room home" / "4-room house": N rooms with N >= 2 is N bedrooms, not a room to let. */
const MULTI_ROOM_HOME = /\b([2-9]|1\d)[- ]rooms?\b/;
const SELF_COMPOUND = /\b(?:self[- ]compound|own gate|private gate|gated|fenced|standalone|stand-alone|compound)\b/;

/** Is the title's first named kind apartment or house? The earlier word wins ("house apartment" is rare). */
function apartmentOrHouse(t: string): "apartment" | "house" | null {
  const a = t.search(APARTMENT);
  const h = t.search(HOUSE);
  if (a >= 0 && (h < 0 || a < h)) return "apartment";
  if (h >= 0) return "house";
  return null;
}

function fromText(t: string, bedrooms: number | null | undefined, strongOnly: boolean): string | null {
  if (!t) return null;
  if (ROOM_SALON.test(t)) return "room_salon";
  if (STUDIO.test(t) && !/recording studio|photo studio/.test(t)) return "studio";
  // "4-room home" is a 4-bedroom house; "1-room house" is one room.
  const multi = MULTI_ROOM_HOME.test(t);
  if (!multi && ROOM_STRONG.test(t) && !/\b[2-9]\s*-?\s*bed/.test(t)) return "room";
  if (strongOnly) return null;
  if (VILLA.test(t) && (bedrooms == null || bedrooms >= 3)) return "villa";
  const kind = apartmentOrHouse(t);
  if (kind) return kind;
  if (VILLA.test(t)) return "house";
  return null;
}

export function inferUnitType(i: UnitTypeInput): UnitTypeResult {
  const title = norm(i.title);
  const t = fromText(title, i.bedrooms, false);
  if (t) return { type: t as UnitType, rule: `title:${t}` };
  const d = fromText(norm(i.description), i.bedrooms, true);
  if (d) return { type: d as UnitType, rule: `description:${d}` };
  switch (i.propertyType) {
    case "Rooms":
      return { type: "room", rule: "propertyType" };
    case "Apartment":
      return { type: "apartment", rule: "propertyType" };
    case "Villa":
      return { type: (i.bedrooms ?? 3) >= 4 ? "villa" : "house", rule: "propertyType" };
    case "Townhouse":
    case "Cottage":
    case "Tinyhouse":
      return { type: "house", rule: "propertyType" };
  }
  const desc = norm(i.description);
  const dk = apartmentOrHouse(desc);
  if (dk) return { type: dk, rule: `description:${dk}` };
  const b = i.bedrooms;
  if (b == null) return { type: "apartment", rule: "default" };
  return { type: b <= 0 ? "studio" : b <= 2 ? "apartment" : "house", rule: "beds" };
}

/** A standalone home with its own gate / compound / entrance, from the ad's words. */
export function hasOwnGate(i: { title?: string | null; description?: string | null }): boolean {
  const t = norm(`${i.title ?? ""} ${i.description ?? ""}`);
  return SELF_COMPOUND.test(t) || /\bself[- ]entrance\b|\bprivate entrance\b/.test(t);
}

/** Furnishing stated in words: true / false / null when the ad is silent (used only when the column is null). */
export function furnishedFromText(i: { title?: string | null; description?: string | null }): boolean | null {
  const t = norm(`${i.title ?? ""} ${i.description ?? ""}`);
  if (/\b(?:un[- ]?furnished|non[- ]furnished|not furnished|sans meubles|bidafite ibikoresho)\b/.test(t)) return false;
  if (/\b(?:semi[- ]furnished|fully furnished|furnished|meuble|equipped)\b/.test(t)) return true;
  return null;
}
