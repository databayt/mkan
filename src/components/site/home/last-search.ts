/**
 * "Continue your search": the last search a visitor made, kept in this browser only.
 * Pure functions first (tested), then thin localStorage wrappers: storage can be
 * blocked, full or absent, and none of that may break a page.
 *
 * Only the query a search form puts in the URL is kept (place, dates, guests).
 * A Nearby search carries coordinates, and coordinates are never stored.
 */

export const LAST_SEARCH_KEY = "mkan:last-search";

export interface LastSearch {
  location: string;
  checkIn?: string;
  checkOut?: string;
  guests?: number;
  adults?: number;
  children?: number;
  infants?: number;
  pets?: number;
}

/** The search form's own ceilings (SEARCH_CONFIG); not imported, so the home bundle stays free of zod and Prisma. */
export const GUEST_LIMITS = { guests: 16, adults: 16, children: 10, infants: 5, pets: 5 } as const;
const NUMBER_KEYS = ["guests", "adults", "children", "infants", "pets"] as const;
const MAX_LOCATION = 200;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `YYYY-MM-DD` from LOCAL components, as the search form writes it (toISOString would shift the day). */
export function localDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** A real calendar day in `YYYY-MM-DD` form, or null. */
function isoDay(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = DATE_RE.exec(v);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(y, mo - 1, d);
  return probe.getFullYear() === y && probe.getMonth() === mo - 1 && probe.getDate() === d ? v : null;
}

function count(v: unknown, max: number): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,4}$/.test(v.trim()) ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.min(Math.floor(n), max);
}

/**
 * One rule for every door: the saver (URL params), the reader (stored JSON) and the server action's
 * input. Null when there is nothing worth continuing: no place, or a Nearby search (lat/lng).
 * Dates are all or nothing: both valid and in order, else both dropped and the place stays.
 * With `today` (a local `YYYY-MM-DD`) a stay that has already begun is dropped too.
 */
export function cleanSearch(raw: unknown, today?: string): LastSearch | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.lat != null || r.lng != null) return null;
  const location = typeof r.location === "string" ? r.location.trim().slice(0, MAX_LOCATION) : "";
  if (!location) return null;

  const out: LastSearch = { location };
  const checkIn = isoDay(r.checkIn);
  const checkOut = isoDay(r.checkOut);
  if (checkIn && checkOut && checkOut > checkIn && !(today && checkIn < today)) {
    out.checkIn = checkIn;
    out.checkOut = checkOut;
  }
  for (const k of NUMBER_KEYS) {
    const n = count(r[k], GUEST_LIMITS[k]);
    if (n !== undefined) out[k] = n;
  }
  return out;
}

/** What `/search` was opened with, to what is worth keeping. */
export function searchToSave(params: Record<string, string | undefined>): LastSearch | null {
  return cleanSearch(params);
}

/** Parse what storage held; anything that is not a valid search is "nothing stored". */
export function parseStored(raw: string | null, today?: string): LastSearch | null {
  if (!raw) return null;
  try {
    return cleanSearch(JSON.parse(raw), today);
  } catch {
    return null;
  }
}

/** The `/search` link for a stored search, with the same params the search forms write. */
export function lastSearchHref(lang: string, s: LastSearch): string {
  const p = new URLSearchParams();
  p.set("location", s.location);
  if (s.checkIn && s.checkOut) {
    p.set("checkIn", s.checkIn);
    p.set("checkOut", s.checkOut);
  }
  const guests = s.guests ?? 0;
  if (guests > 0 || (s.pets ?? 0) > 0) {
    p.set("guests", String(guests));
    if (s.adults !== undefined) p.set("adults", String(s.adults));
    if (s.children !== undefined) p.set("children", String(s.children));
    if (s.infants !== undefined) p.set("infants", String(s.infants));
    if ((s.pets ?? 0) > 0) p.set("pets", String(s.pets));
  }
  return `/${lang}/search?${p.toString()}`;
}

/** "Dec 18 – 20" in the visitor's language. Parsed as LOCAL dates, so a day never shifts with the time zone. */
export function datesLabel(checkIn: string, checkOut: string, locale: string): string {
  const [a, b] = [checkIn, checkOut].map((v) => {
    const m = DATE_RE.exec(v);
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  });
  if (!a || !b) return "";
  try {
    return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).formatRange(a, b);
  } catch {
    return "";
  }
}

export function saveLastSearch(s: LastSearch): void {
  try {
    window.localStorage.setItem(LAST_SEARCH_KEY, JSON.stringify(s));
  } catch {
    // Blocked or full: the search itself already worked.
  }
}

export function loadLastSearch(now: Date = new Date()): LastSearch | null {
  try {
    return parseStored(window.localStorage.getItem(LAST_SEARCH_KEY), localDate(now));
  } catch {
    return null;
  }
}
