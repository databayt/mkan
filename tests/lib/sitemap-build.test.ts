// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

// SITE_URL (src/lib/metadata.ts) is NEXTAUTH_URL, read at import: production's value.
vi.hoisted(() => { process.env.NEXTAUTH_URL = "https://www.mkan.sd"; });

import { sitemapEntries, type SitemapListing } from "@/lib/sitemap-build";

afterEach(() => vi.unstubAllEnvs());

const home = (id: number, lead: boolean): SitemapListing => ({
  id, code: lead ? null : `000${id}-01`, sourceListingId: null, updatedAt: new Date("2026-12-01"),
  path: lead ? `/k/K${id}` : `/listings/000${id}-01`, lead,
});
const listings = [home(1, false), home(2, true)];
const offices = [{ id: "o1", updatedAt: new Date("2026-12-01") }];
const urls = (country: "SD" | "RW") => sitemapEntries({ country, listings, offices }).map((e) => e.url);

describe("sitemap per host", () => {
  it("Sudan, switch off: exactly what it always listed (legacy languages, every page, every home, transport)", () => {
    const u = urls("SD");
    expect(u).toContain("https://www.mkan.sd/ar");
    expect(u).toContain("https://www.mkan.sd/rw/today");
    expect(u).toContain("https://www.mkan.sd/en/k/K2");
    expect(u).toContain("https://www.mkan.sd/ar/travel/offices/o1");
    expect(u.some((x) => x.includes("/fr"))).toBe(false);
    expect(u.some((x) => x.includes("mkan.rw"))).toBe(false);
  });

  it("Sudan, switch on: ar and en only, transport pages, no Rwanda-only pages or broker homes", () => {
    vi.stubEnv("MKAN_RW_LIVE", "1");
    const u = urls("SD");
    expect(u).toContain("https://www.mkan.sd/ar/travel");
    expect(u).toContain("https://www.mkan.sd/en/travel/offices/o1");
    expect(u).toContain("https://www.mkan.sd/ar/listings/0001-01");
    expect(u.some((x) => /\/(rw|fr)\b/.test(x))).toBe(false);
    expect(u.some((x) => x.includes("/today") || x.includes("/k/K"))).toBe(false);
    expect(u.every((x) => x.startsWith("https://www.mkan.sd/"))).toBe(true);
  });

  it("Rwanda: its four languages on www.mkan.rw, its homes, no transport, no Sudan pages", () => {
    const u = urls("RW");
    expect(u).toContain("https://www.mkan.rw/en");
    expect(u).toContain("https://www.mkan.rw/fr");
    expect(u).toContain("https://www.mkan.rw/rw/search");
    expect(u).toContain("https://www.mkan.rw/en/today");
    expect(u).toContain("https://www.mkan.rw/en/k/K2");
    expect(u.some((x) => x.includes("/travel"))).toBe(false);
    expect(u.every((x) => x.startsWith("https://www.mkan.rw/"))).toBe(true);
  });

  it("never lists the pages hidden until their programs exist (gift cards, refer, co-hosts)", () => {
    const hidden = /\/(giftcards|refer|co-hosts)$/;
    expect([...urls("SD"), ...urls("RW")].filter((x) => hidden.test(x))).toEqual([]);
  });

  it("hreflang lists only the site's own languages", () => {
    const rw = sitemapEntries({ country: "RW", listings: [], offices: [] }).find((e) => e.url === "https://www.mkan.rw/en");
    expect(Object.keys(rw!.alternates!.languages!).sort()).toEqual(["ar", "en", "fr", "rw"]);
    vi.stubEnv("MKAN_RW_LIVE", "1");
    const sd = sitemapEntries({ country: "SD", listings: [], offices: [] }).find((e) => e.url === "https://www.mkan.sd/ar");
    expect(Object.keys(sd!.alternates!.languages!).sort()).toEqual(["ar", "en"]);
  });
});
