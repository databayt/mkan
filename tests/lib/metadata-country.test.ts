// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

// SITE_URL (src/lib/metadata.ts) is NEXTAUTH_URL, read at import: production's value.
vi.hoisted(() => { process.env.NEXTAUTH_URL = "https://www.mkan.sd"; });

const country = vi.hoisted(() => ({ current: "SD" as "SD" | "RW" }));
vi.mock("@/lib/country-server", () => ({ requestCountry: async () => country.current }));

import { createMetadata } from "@/lib/metadata";
import robots from "@/app/robots";
import { organizationJsonLd, webSiteJsonLd } from "@/components/seo/json-ld";

afterEach(() => { vi.unstubAllEnvs(); country.current = "SD"; });

const canonical = (m: ReturnType<typeof createMetadata>) => (m.alternates as { canonical: string }).canonical;
const langs = (m: ReturnType<typeof createMetadata>) => (m.alternates as { languages: Record<string, string> }).languages;

describe("createMetadata per country", () => {
  it("a Rwanda page is canonical on www.mkan.rw with its own four languages", () => {
    const m = createMetadata({ title: "t", description: "d", locale: "fr", path: "/search", country: "RW" });
    expect(canonical(m)).toBe("https://www.mkan.rw/fr/search");
    expect(langs(m)).toEqual({
      en: "https://www.mkan.rw/en/search",
      fr: "https://www.mkan.rw/fr/search",
      rw: "https://www.mkan.rw/rw/search",
      ar: "https://www.mkan.rw/ar/search",
      "x-default": "https://www.mkan.rw/en/search",
    });
  });

  it("a shared page stays on mkan.sd with en/ar, switch on or off", () => {
    for (const live of [false, true]) {
      if (live) vi.stubEnv("MKAN_RW_LIVE", "1");
      const m = createMetadata({ title: "t", description: "d", locale: "en", path: "/listings/0001-01" });
      expect(canonical(m)).toBe("https://www.mkan.sd/en/listings/0001-01");
      expect(Object.keys(langs(m)).sort()).toEqual(["ar", "en", "x-default"]);
      expect(langs(m)["x-default"]).toBe("https://www.mkan.sd/ar/listings/0001-01");
    }
  });

  it("Rwanda-only paths move to www.mkan.rw only once the switch is on", () => {
    const k = () => createMetadata({ title: "t", description: "d", locale: "en", path: "/k/K5808" });
    expect(canonical(k())).toBe("https://www.mkan.sd/en/k/K5808");
    vi.stubEnv("MKAN_RW_LIVE", "1");
    expect(canonical(k())).toBe("https://www.mkan.rw/en/k/K5808");
    for (const p of ["/tt", "/today", "/find"]) expect(canonical(createMetadata({ title: "t", description: "d", locale: "ar", path: p }))).toBe(`https://www.mkan.rw/ar${p}`);
    expect(Object.keys(langs(k())).sort()).toEqual(["ar", "en", "fr", "rw", "x-default"]);
  });

  it("JSON-LD names the right origin", () => {
    expect((organizationJsonLd("RW") as { url: string }).url).toBe("https://www.mkan.rw");
    expect((organizationJsonLd() as { url: string }).url).toBe("https://www.mkan.sd");
    const site = webSiteJsonLd("fr", "RW") as { url: string; potentialAction: { target: { urlTemplate: string } } };
    expect(site.url).toBe("https://www.mkan.rw/fr");
    expect(site.potentialAction.target.urlTemplate).toBe("https://www.mkan.rw/fr/search?location={search_term_string}");
  });
});

describe("robots.txt per host", () => {
  it("names the sitemap of the host asked", async () => {
    expect((await robots()).sitemap).toBe("https://www.mkan.sd/sitemap.xml");
    country.current = "RW";
    expect((await robots()).sitemap).toBe("https://www.mkan.rw/sitemap.xml");
  });
});
