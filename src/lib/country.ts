/**
 * One app, one database, two country sites (databayt/mkan#158): www.mkan.sd is Sudan, www.mkan.rw is
 * Rwanda. Pure and edge-safe — the proxy, server components, the client and the scripts all read it.
 *
 * Everything that changes what www.mkan.sd does sits behind one switch, `rwLive()`
 * (MKAN_RW_LIVE=1). mkan.rw is not in DNS yet, so with the switch off the Sudan site behaves exactly
 * as it did; a request that does arrive on a Rwanda host (or on rw.localhost in development) is served
 * as Rwanda either way, because the host is the only signal there is.
 */

export type Country = "SD" | "RW";

export interface CountrySite {
  code: Country;
  /** The canonical origin — what a link, a canonical tag and a sitemap carry. */
  origin: string;
  /** The bare domain, which 308s to `origin`'s host. */
  apex: string;
  /** `Location.country` as the catalogue stores it. */
  locationCountry: "Sudan" | "Rwanda";
  currency: "SDG" | "RWF";
  /** Offered languages, the default first. */
  locales: readonly string[];
  defaultLocale: string;
  /** Intercity transport (/travel) exists in Sudan only. */
  hasTravel: boolean;
}

export const COUNTRIES: Record<Country, CountrySite> = {
  SD: {
    code: "SD",
    origin: "https://www.mkan.sd",
    apex: "mkan.sd",
    locationCountry: "Sudan",
    currency: "SDG",
    locales: ["ar", "en"],
    defaultLocale: "ar",
    hasTravel: true,
  },
  RW: {
    code: "RW",
    origin: "https://www.mkan.rw",
    apex: "mkan.rw",
    locationCountry: "Rwanda",
    currency: "RWF",
    locales: ["en", "fr", "rw", "ar"],
    defaultLocale: "en",
    hasTravel: false,
  },
};

/** The single switch. Off: www.mkan.sd is untouched. On: the two sites are told apart. */
export const rwLive = (): boolean => process.env.MKAN_RW_LIVE === "1";

/** Hostnames that mean Rwanda in local development only (`curl -H 'Host: rw.localhost:3000'`). */
const DEV_RW_HOSTS = new Set(["rw.localhost"]);

/** The hostname of a Host header: lowercase, no port, no trailing dot. */
export function bareHost(host: string | null | undefined): string {
  return (host ?? "").trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
}

/** mkan.rw and *.mkan.rw are Rwanda; everything else — mkan.sd, workers.dev, localhost — is Sudan. */
export function countryOfHost(host: string | null | undefined): Country {
  const h = bareHost(host);
  if (h === "mkan.rw" || h.endsWith(".mkan.rw")) return "RW";
  if (process.env.NODE_ENV !== "production" && DEV_RW_HOSTS.has(h)) return "RW";
  return "SD";
}

/** Whether the request is for the bare apex (mkan.rw) rather than www. */
export const isApexHost = (host: string | null | undefined): boolean => {
  const h = bareHost(host);
  return Object.values(COUNTRIES).some((c) => c.apex === h);
};

/** The hosts auth may run on: the canonical hosts only, never an arbitrary Host header. */
export const KNOWN_ORIGINS: readonly string[] = Object.values(COUNTRIES).map((c) => c.origin);

/** The origin of a known host (production or the dev override), or null for anything else. */
export function knownOriginOfHost(host: string | null | undefined): string | null {
  const h = bareHost(host);
  for (const c of Object.values(COUNTRIES)) {
    if (h === new URL(c.origin).hostname) return c.origin;
  }
  return null;
}

/**
 * The origin auth may run on for this Host header: a canonical country host, or — in development only —
 * the rw.localhost override (with the protocol and port the request came in on). Anything else is null,
 * so an arbitrary Host header never becomes a redirect target or an OAuth callback.
 */
export function authOriginOf(host: string | null | undefined, protocol?: string | null): string | null {
  const known = knownOriginOfHost(host);
  if (known) return known;
  if (process.env.NODE_ENV !== "production" && DEV_RW_HOSTS.has(bareHost(host))) {
    return `${protocol === "https" ? "https" : "http"}://${(host ?? "").trim().toLowerCase()}`;
  }
  return null;
}

export const siteOf = (country: Country): CountrySite => COUNTRIES[country];

/** What Sudan negotiated over before the Rwanda site existed; it stays the Sudan list until the switch is on. */
export const SD_LEGACY_LOCALES: readonly string[] = ["en", "ar", "rw"];

/**
 * The languages a host offers right now. Rwanda: its own four. Sudan: ar and en once the switch is on,
 * and until then the three it has always had, so nothing about www.mkan.sd moves ahead of the switch.
 */
export function offeredLocales(country: Country): readonly string[] {
  if (country === "RW") return COUNTRIES.RW.locales;
  return rwLive() ? COUNTRIES.SD.locales : SD_LEGACY_LOCALES;
}

export const offersLocale = (country: Country, locale: string): boolean => offeredLocales(country).includes(locale);

/**
 * `Location.country` to filter a catalogue read by, or undefined for no filter. Rwanda always filters;
 * Sudan filters only once the switch is on, so until then it shows every home as it always did.
 */
export function catalogueCountry(country: Country): "Sudan" | "Rwanda" | undefined {
  if (country === "RW") return "Rwanda";
  return rwLive() ? "Sudan" : undefined;
}

/**
 * Where a page lives for a crawler: Rwanda-only surfaces (/k, /tt, /today, /find) are canonical on the
 * Rwanda site once it is live, the shared generic pages stay on the Sudan site. A page rendered for the
 * Rwanda host is always Rwanda's.
 */
const RW_ONLY_PATH = /^\/(?:k|tt|today|find)(?:\/|$)/;
export const isRwOnlyPath = (pathWithoutLocale: string): boolean => RW_ONLY_PATH.test(pathWithoutLocale);

export function canonicalCountry(pathWithoutLocale: string, rendered: Country = "SD"): Country {
  if (rendered === "RW") return "RW";
  return rwLive() && isRwOnlyPath(pathWithoutLocale) ? "RW" : "SD";
}

/** Internal path segment the proxy rewrites the Rwanda host's home and search to (never served directly). */
export const RW_INTERNAL_SEGMENT = "country-rw";
