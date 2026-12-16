// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COUNTRIES,
  authOriginOf,
  canonicalCountry,
  catalogueCountry,
  countryOfHost,
  isApexHost,
  isRwOnlyPath,
  knownOriginOfHost,
  offeredLocales,
  rwLive,
} from "@/lib/country";

beforeEach(() => vi.stubEnv("NODE_ENV", "test"));
afterEach(() => vi.unstubAllEnvs());

describe("countryOfHost", () => {
  it("mkan.rw and every subdomain of it are Rwanda", () => {
    for (const h of ["mkan.rw", "www.mkan.rw", "WWW.MKAN.RW", "www.mkan.rw:443", "x.y.mkan.rw", "www.mkan.rw."]) expect(countryOfHost(h), h).toBe("RW");
  });
  it("everything else is Sudan, including look-alikes", () => {
    for (const h of ["mkan.sd", "www.mkan.sd", "mkan.rw.evil.com", "evilmkan.rw", "notmkan.rw", "localhost:3000", "mkan.xxx.workers.dev", "", null, undefined]) expect(countryOfHost(h), String(h)).toBe("SD");
  });
  it("rw.localhost is Rwanda in development, never in production", () => {
    expect(countryOfHost("rw.localhost:3000")).toBe("RW");
    vi.stubEnv("NODE_ENV", "production");
    expect(countryOfHost("rw.localhost:3000")).toBe("SD");
  });
});

describe("the switch", () => {
  it("is off unless MKAN_RW_LIVE is exactly 1", () => {
    expect(rwLive()).toBe(false);
    for (const v of ["", "0", "true", "yes"]) { vi.stubEnv("MKAN_RW_LIVE", v); expect(rwLive(), v).toBe(false); }
    vi.stubEnv("MKAN_RW_LIVE", "1");
    expect(rwLive()).toBe(true);
  });
  it("catalogueCountry: Rwanda always filters, Sudan only when the switch is on", () => {
    expect(catalogueCountry("RW")).toBe("Rwanda");
    expect(catalogueCountry("SD")).toBeUndefined();
    vi.stubEnv("MKAN_RW_LIVE", "1");
    expect(catalogueCountry("SD")).toBe("Sudan");
  });
  it("Sudan offers its legacy three languages until the switch, then ar and en", () => {
    expect(offeredLocales("SD")).toEqual(["en", "ar", "rw"]);
    vi.stubEnv("MKAN_RW_LIVE", "1");
    expect(offeredLocales("SD")).toEqual(["ar", "en"]);
    expect(offeredLocales("RW")).toEqual(["en", "fr", "rw", "ar"]);
  });
});

describe("country table", () => {
  it("origins, currency, defaults and travel", () => {
    expect(COUNTRIES.SD).toMatchObject({ origin: "https://www.mkan.sd", locationCountry: "Sudan", currency: "SDG", defaultLocale: "ar", hasTravel: true });
    expect(COUNTRIES.RW).toMatchObject({ origin: "https://www.mkan.rw", locationCountry: "Rwanda", currency: "RWF", defaultLocale: "en", hasTravel: false });
  });
  it("apex hosts", () => {
    expect(isApexHost("mkan.rw")).toBe(true);
    expect(isApexHost("mkan.sd")).toBe(true);
    expect(isApexHost("www.mkan.rw")).toBe(false);
  });
});

describe("canonical country of a path", () => {
  it("Rwanda-only paths", () => {
    for (const p of ["/k/K5808", "/tt", "/today", "/today/x", "/find"]) expect(isRwOnlyPath(p), p).toBe(true);
    for (const p of ["/", "/listings/1", "/kitchen", "/ttx", "/findings", "/travel"]) expect(isRwOnlyPath(p), p).toBe(false);
  });
  it("stay on Sudan until the switch; move to Rwanda after; a Rwanda-rendered page is Rwanda's", () => {
    expect(canonicalCountry("/k/K1")).toBe("SD");
    vi.stubEnv("MKAN_RW_LIVE", "1");
    expect(canonicalCountry("/k/K1")).toBe("RW");
    expect(canonicalCountry("/listings/1")).toBe("SD");
    expect(canonicalCountry("/listings/1", "RW")).toBe("RW");
  });
});

describe("auth origin — only our own hosts", () => {
  it("known hosts map to their canonical origin", () => {
    expect(authOriginOf("www.mkan.rw")).toBe("https://www.mkan.rw");
    expect(authOriginOf("www.mkan.sd:443")).toBe("https://www.mkan.sd");
    expect(knownOriginOfHost("WWW.MKAN.RW")).toBe("https://www.mkan.rw");
  });
  it("an arbitrary Host header is never an origin", () => {
    for (const h of ["evil.com", "www.mkan.rw.evil.com", "mkan.rw", "localhost:3000", "attacker.mkan.rw", "", null]) expect(authOriginOf(h), String(h)).toBeNull();
  });
  it("rw.localhost works in development only, keeping the port and protocol", () => {
    expect(authOriginOf("rw.localhost:3000", "http")).toBe("http://rw.localhost:3000");
    vi.stubEnv("NODE_ENV", "production");
    expect(authOriginOf("rw.localhost:3000", "http")).toBeNull();
  });
});
