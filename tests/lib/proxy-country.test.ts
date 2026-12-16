// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The two country sites through the proxy (databayt/mkan#158): www.mkan.sd and www.mkan.rw are one
 * app told apart by Host. Real locale negotiation (no mocks of negotiator / localematcher); the
 * locales and route tables are fixed so the cases do not move with the app's config.
 */
vi.mock("@/components/internationalization/config", () => ({
  i18n: { defaultLocale: "ar", locales: ["en", "ar", "rw", "fr"] },
}));
vi.mock("../../routes", () => ({
  publicRoutes: ["/", "/listings", "/search", "/help", "/travel", "/today", "/tt", "/find", "/k"],
  authRoutes: ["/login", "/join", "/register"],
  protectedPrefixes: ["/dashboard", "/hosting"],
  apiAuthPrefix: "/api/auth",
  DEFAULT_LOGIN_REDIRECT: "/hosting/listings",
}));

import { proxy } from "../../src/proxy";
import { NextRequest, type NextResponse } from "next/server";

const SD = "www.mkan.sd";
const RW = "www.mkan.rw";

function req(
  path: string,
  o: { host?: string; method?: string; cookies?: Record<string, string>; lang?: string } = {},
): NextRequest {
  const headers = new Headers({ host: o.host ?? SD });
  if (o.lang) headers.set("accept-language", o.lang);
  const r = new NextRequest(new URL(path, "http://localhost:3000"), { method: o.method ?? "GET", headers });
  for (const [k, v] of Object.entries(o.cookies ?? {})) r.cookies.set(k, v);
  return r;
}
const loc = (r: NextResponse) => r.headers.get("location") ?? "";
const to = (r: NextResponse) => { const u = new URL(loc(r)); return `${u.origin === "http://localhost:3000" ? "" : u.origin}${u.pathname}${u.search}`; };
const rewrite = (r: NextResponse) => {
  const v = r.headers.get("x-middleware-rewrite");
  if (!v) return null;
  const u = new URL(v);
  return `${u.pathname}${u.search}`;
};
const passes = (r: NextResponse) => !loc(r) && !rewrite(r);

beforeEach(() => vi.stubEnv("NODE_ENV", "test"));
afterEach(() => vi.unstubAllEnvs());

describe("switch off — www.mkan.sd is untouched", () => {
  it("locale negotiation is the old one: ar default, rw only on an explicit tag, French stays ar", async () => {
    expect(to(await proxy(req("/", { lang: "fr-FR,fr;q=0.9" })))).toBe("/ar");
    expect(to(await proxy(req("/", { lang: "en-US" })))).toBe("/en");
    expect(to(await proxy(req("/", { lang: "rw-RW,en;q=0.5" })))).toBe("/rw");
    // unchanged from before: rw wins when no en/ar tag is named at all
    expect(to(await proxy(req("/", { lang: "fr-FR,rw;q=0.5" })))).toBe("/rw");
    expect(to(await proxy(req("/", { cookies: { NEXT_LOCALE: "rw" } })))).toBe("/rw");
    expect(to(await proxy(req("/", { cookies: { NEXT_LOCALE: "fr" }, lang: "en" })))).toBe("/en");
  });

  it("/fr is not a public page on Sudan: it goes to the same path in ar", async () => {
    const r = await proxy(req("/fr/help?x=1"));
    expect(r.status).toBe(307);
    expect(to(r)).toBe("/ar/help?x=1");
    expect(to(await proxy(req("/fr")))).toBe("/ar");
  });

  it("serves every legacy locale and Rwanda-only page in place, no redirect, no rewrite", async () => {
    for (const p of ["/rw/help", "/en/k/K5808", "/en/tt", "/ar/today", "/en/find", "/en/travel", "/ar/search", "/en"]) {
      expect(passes(await proxy(req(p))), p).toBe(true);
    }
  });

  it("the apex mkan.sd still goes to www; the internal pages are still never an address", async () => {
    const r = await proxy(req("/en/travel", { host: "mkan.sd" }));
    expect(r.status).toBe(308);
    expect(loc(r)).toContain("https://www.mkan.sd/en/travel");
    expect(to(await proxy(req("/en/country-rw")))).toBe("/en");
  });
});

describe("apex mkan.rw", () => {
  it("page loads go to www.mkan.rw with 308, path and query kept; POST and /api are served in place", async () => {
    const r = await proxy(req("/en/search?location=Kigali", { host: "mkan.rw" }));
    expect(r.status).toBe(308);
    expect(loc(r)).toBe("https://www.mkan.rw/en/search?location=Kigali");
    expect(loc(await proxy(req("/en/search", { host: "mkan.rw", method: "POST" })))).toBe("");
    expect(passes(await proxy(req("/api/health", { host: "mkan.rw" })))).toBe(true);
    expect(passes(await proxy(req("/api/webhooks/x", { host: "mkan.rw", method: "POST" })))).toBe(true);
  });
});

describe("www.mkan.rw — locale choice", () => {
  it("default en; French browsers get fr, never rw; an explicit rw tag gets rw", async () => {
    expect(to(await proxy(req("/", { host: RW })))).toBe("/en");
    expect(to(await proxy(req("/", { host: RW, lang: "fr-FR,fr;q=0.9,en;q=0.8" })))).toBe("/fr");
    expect(to(await proxy(req("/", { host: RW, lang: "fr-RW" })))).toBe("/fr");
    expect(to(await proxy(req("/", { host: RW, lang: "rw-RW,fr;q=0.8" })))).toBe("/rw");
    expect(to(await proxy(req("/", { host: RW, lang: "kin" })))).toBe("/rw");
    expect(to(await proxy(req("/", { host: RW, lang: "fr,rw;q=0.5" })))).toBe("/fr");
    expect(to(await proxy(req("/", { host: RW, lang: "ar-SD" })))).toBe("/ar");
    expect(to(await proxy(req("/", { host: RW, lang: "de" })))).toBe("/en");
  });
  it("the cookie wins when the country offers it", async () => {
    expect(to(await proxy(req("/", { host: RW, cookies: { NEXT_LOCALE: "fr" }, lang: "en" })))).toBe("/fr");
    expect(to(await proxy(req("/", { host: RW, cookies: { NEXT_LOCALE: "xx" }, lang: "en" })))).toBe("/en");
  });
  it("a locale-less deep link keeps its path and query", async () => {
    expect(to(await proxy(req("/search?location=Kimironko", { host: RW })))).toBe("/en/search?location=Kimironko");
  });
});

describe("www.mkan.rw — home and search render from internal pages", () => {
  it.each(["/en", "/fr", "/rw", "/ar"])("%s is rewritten to its own path", async (p) => {
    expect(rewrite(await proxy(req(p, { host: RW })))).toBe(`${p}/country-rw`);
  });
  it("search is rewritten too, query kept, whatever the method (server actions post to the page)", async () => {
    expect(rewrite(await proxy(req("/en/search?location=Kigali&guests=2", { host: RW })))).toBe("/en/country-rw/search?location=Kigali&guests=2");
    expect(rewrite(await proxy(req("/en/search", { host: RW, method: "POST" })))).toBe("/en/country-rw/search");
  });
  it("other pages are not rewritten, and the Sudan host never is", async () => {
    for (const p of ["/en/help", "/en/listings/0001-01", "/en/k/K5", "/en/login"]) expect(rewrite(await proxy(req(p, { host: RW }))), p).toBeNull();
    expect(rewrite(await proxy(req("/en", { host: SD })))).toBeNull();
    expect(rewrite(await proxy(req("/en/search", { host: SD })))).toBeNull();
  });
  it("the rewrite still carries the security headers", async () => {
    const r = await proxy(req("/en", { host: RW }));
    expect(r.headers.get("x-mw-ran")).toBe("1");
    expect(r.headers.get("x-frame-options")).toBe("DENY");
    expect(r.headers.get("x-request-id")).toBeTruthy();
  });
  it("a direct hit on an internal path redirects to the public one, on either host", async () => {
    for (const host of [RW, SD]) {
      const home = await proxy(req("/en/country-rw", { host }));
      expect(home.status).toBe(308);
      expect(to(home)).toBe("/en");
      const search = await proxy(req("/fr/country-rw/search?location=x", { host }));
      expect(to(search)).toBe("/fr/search?location=x");
      expect(search.headers.get("x-mw-ran")).toBe("1");
    }
    expect(to(await proxy(req("/country-rw", { host: RW })))).toBe("/en/country-rw"); // locale first, then the next hop
  });
});

describe("www.mkan.rw — no travel", () => {
  it("/travel and /travel-host page loads go to the Rwanda home in the same language", async () => {
    for (const p of ["/en/travel", "/fr/travel/offices/3?x=1", "/ar/travel-host", "/rw/travel/search"]) {
      const r = await proxy(req(p, { host: RW }));
      expect(r.status, p).toBe(307);
      expect(to(r), p).toBe(`/${p.slice(1, 3)}`);
      expect(r.headers.get("x-mw-ran")).toBe("1");
    }
  });
  it("POST and /api are left alone; a path that only starts with travel is not travel", async () => {
    expect(passes(await proxy(req("/en/travel", { host: RW, method: "POST" })))).toBe(true);
    expect(passes(await proxy(req("/api/travel/x", { host: RW })))).toBe(true);
    expect(passes(await proxy(req("/en/traveller", { host: RW })))).toBe(true);
  });
  it("Sudan keeps its travel", async () => {
    expect(passes(await proxy(req("/en/travel", { host: SD })))).toBe(true);
  });
});

describe("switch on — www.mkan.sd hands Rwanda-only pages to www.mkan.rw", () => {
  beforeEach(() => vi.stubEnv("MKAN_RW_LIVE", "1"));

  it.each([
    ["/en/k/K5808", "https://www.mkan.rw/en/k/K5808"],
    ["/ar/k/K5808?s=tiktok_bio", "https://www.mkan.rw/ar/k/K5808?s=tiktok_bio"],
    ["/en/tt", "https://www.mkan.rw/en/tt"],
    ["/ar/today", "https://www.mkan.rw/ar/today"],
    ["/en/today/anything?x=1", "https://www.mkan.rw/en/today/anything?x=1"],
    ["/en/find?c=abc&s=sig", "https://www.mkan.rw/en/find?c=abc&s=sig"],
  ])("%s -> 307 %s", async (path, want) => {
    const r = await proxy(req(path));
    expect(r.status).toBe(307);
    expect(loc(r)).toBe(want);
    expect(r.headers.get("x-mw-ran")).toBe("1");
  });

  it("keeps the language when Rwanda offers it (en ar fr rw)", async () => {
    expect(loc(await proxy(req("/fr/tt")))).toBe("https://www.mkan.rw/fr/tt");
    expect(loc(await proxy(req("/rw/tt")))).toBe("https://www.mkan.rw/rw/tt");
  });

  it("/find stays on .sd for a visitor holding the session cookie or the agent's visitor cookie", async () => {
    expect(passes(await proxy(req("/en/find", { cookies: { mkan_agent: "k.1" } })))).toBe(true);
    expect(passes(await proxy(req("/en/find", { cookies: { "next-auth.session-token": "x" } })))).toBe(true);
    // the cookies never keep /k, /tt or /today here
    expect((await proxy(req("/en/tt", { cookies: { mkan_agent: "k.1" } }))).status).toBe(307);
  });

  it("only page loads: POST and /api are served in place", async () => {
    expect(passes(await proxy(req("/en/tt", { method: "POST" })))).toBe(true);
    expect(passes(await proxy(req("/api/agent/chats")))).toBe(true);
  });

  it("everything else on .sd is served as before", async () => {
    for (const p of ["/en", "/ar/search", "/en/help", "/en/travel", "/en/listings/0001-01"]) expect(passes(await proxy(req(p))), p).toBe(true);
  });

  it("a language Sudan does not offer goes to the same path in ar", async () => {
    const r = await proxy(req("/rw/help?x=1"));
    expect(r.status).toBe(307);
    expect(to(r)).toBe("/ar/help?x=1");
    expect(to(await proxy(req("/fr")))).toBe("/ar");
    expect(r.headers.get("x-mw-ran")).toBe("1");
  });
  it("Sudan negotiates ar/en only", async () => {
    expect(to(await proxy(req("/", { lang: "rw-RW,en;q=0.5" })))).toBe("/en");
    expect(to(await proxy(req("/", { lang: "fr-FR" })))).toBe("/ar");
    expect(to(await proxy(req("/", { cookies: { NEXT_LOCALE: "rw" }, lang: "en" })))).toBe("/en");
  });
  it("Rwanda offers all four, so none is redirected there; its default is en", async () => {
    for (const l of ["en", "fr", "rw", "ar"]) expect(passes(await proxy(req(`/${l}/help`, { host: RW }))), l).toBe(true);
  });
});

describe("the dev override", () => {
  it("rw.localhost is the Rwanda site in development", async () => {
    expect(rewrite(await proxy(req("/en", { host: "rw.localhost:3000" })))).toBe("/en/country-rw");
    expect(to(await proxy(req("/en/travel", { host: "rw.localhost:3000" })))).toBe("/en");
  });
});
