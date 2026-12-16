// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Auth on two hosts (databayt/mkan#158). NEXTAUTH_URL is https://www.mkan.sd and next-auth v5 rewrites
 * every request to that origin, so a login on www.mkan.rw came back with callbacks, CSRF and redirects on
 * .sd and no session. This drives the real route handler and the real Auth.js core in-process (only the
 * database is mocked): csrf, a credentials login with a wrong password, and an OAuth sign-in start.
 */
const env = vi.hoisted(() => {
  Object.assign(process.env, {
    NODE_ENV: "production",
    NEXTAUTH_URL: "https://www.mkan.sd",
    AUTH_SECRET: "test-secret-at-least-32-characters-long!!",
    NEXTAUTH_SECRET: "test-secret-at-least-32-characters-long!!",
    FACEBOOK_CLIENT_ID: "fb-id",
    FACEBOOK_CLIENT_SECRET: "fb-secret",
    GOOGLE_CLIENT_ID: "g-id",
    GOOGLE_CLIENT_SECRET: "g-secret",
  });
  return {};
});
void env;

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/env-check", () => ({ validateEnv: () => undefined }));
vi.mock("@/components/auth/user", () => ({ getUserByIdentifier: vi.fn().mockResolvedValue(null), getUserById: vi.fn().mockResolvedValue(null) }));
vi.mock("@/components/auth/verification/2f-confirmation", () => ({ getTwoFactorConfirmationByUserId: vi.fn() }));
vi.mock("@/components/auth/account", () => ({ getAccountByUserId: vi.fn() }));

import { NextRequest } from "next/server";

let GET: (req: NextRequest) => Promise<Response>;
let POST: (req: NextRequest) => Promise<Response>;

beforeAll(async () => {
  ({ GET, POST } = await import("@/app/api/auth/[...nextauth]/route"));
});
afterAll(() => vi.unstubAllEnvs());

const call = (handler: typeof GET, host: string, path: string, init: { method?: string; cookie?: string; body?: URLSearchParams } = {}) =>
  handler(
    new NextRequest(`https://${host}${path}`, {
      method: init.method ?? "GET",
      headers: {
        host,
        "x-forwarded-proto": "https",
        ...(init.cookie ? { cookie: init.cookie } : {}),
        ...(init.body ? { "content-type": "application/x-www-form-urlencoded" } : {}),
      },
      body: init.body,
    }),
  );

const jar = (res: Response) => res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

async function csrf(host: string) {
  const res = await call(GET, host, "/api/auth/csrf");
  const { csrfToken } = (await res.json()) as { csrfToken: string };
  return { csrfToken, cookie: jar(res), setCookie: res.headers.getSetCookie() };
}

describe.each([
  ["www.mkan.rw", "https://www.mkan.rw"],
  ["www.mkan.sd", "https://www.mkan.sd"],
])("auth on %s", (host, origin) => {
  it("issues a CSRF token and a host-only secure CSRF cookie", async () => {
    const { csrfToken, setCookie } = await csrf(host);
    expect(csrfToken).toBeTruthy();
    const c = setCookie.find((x) => x.startsWith("__Host-next-auth.csrf-token="))!;
    expect(c).toContain("Secure");
    expect(c).not.toMatch(/domain=/i);
  });

  it("a wrong password lands back on the login page of the SAME host, with no session cookie", async () => {
    const { csrfToken, cookie } = await csrf(host);
    const res = await call(POST, host, "/api/auth/callback/credentials", {
      method: "POST",
      cookie,
      body: new URLSearchParams({ csrfToken, identifier: "nobody@example.invalid", password: "wrong-password", callbackUrl: `${origin}/en/hosting` }),
    });
    expect(res.status).toBe(302);
    const location = res.headers.get("location")!;
    expect(location.startsWith(`${origin}/login`)).toBe(true);
    expect(location).toContain("error=CredentialsSignin");
    expect(res.headers.getSetCookie().some((c) => c.startsWith("__Secure-next-auth.session-token=") && !/max-age=0/i.test(c) && !/expires=Thu, 01 Jan 1970/i.test(c))).toBe(false);
  });

  it("an OAuth sign-in starts with this host's callback as the redirect_uri", async () => {
    const { csrfToken, cookie } = await csrf(host);
    const res = await call(POST, host, "/api/auth/signin/facebook", {
      method: "POST",
      cookie,
      body: new URLSearchParams({ csrfToken, callbackUrl: "/en/hosting" }),
    });
    expect(res.status).toBe(302);
    const to = new URL(res.headers.get("location")!);
    expect(to.hostname).toBe("www.facebook.com");
    expect(to.searchParams.get("redirect_uri")).toBe(`${origin}/api/auth/callback/facebook`);
    expect(res.headers.getSetCookie().some((c) => c.startsWith("__Secure-next-auth.callback-url="))).toBe(true);
  });
});

describe("the bug this fixes", () => {
  it("the stock next-auth handler answers a www.mkan.rw login with a www.mkan.sd redirect", async () => {
    const stock = (await import("../../auth")).POST as unknown as typeof POST;
    const { csrfToken, cookie } = await csrf("www.mkan.rw");
    const res = await call(stock, "www.mkan.rw", "/api/auth/callback/credentials", {
      method: "POST",
      cookie,
      body: new URLSearchParams({ csrfToken, identifier: "nobody@example.invalid", password: "x", callbackUrl: "/en" }),
    });
    expect(res.headers.get("location")!.startsWith("https://www.mkan.sd/login")).toBe(true);
  });
});

describe("an arbitrary Host header is never trusted", () => {
  it.each(["evil.example", "www.mkan.rw.evil.example", "attacker.mkan.rw"])("%s gets the stock handler, pinned to NEXTAUTH_URL", async (host) => {
    const { csrfToken, cookie } = await csrf(host);
    const res = await call(POST, host, "/api/auth/callback/credentials", {
      method: "POST",
      cookie,
      body: new URLSearchParams({ csrfToken, identifier: "nobody@example.invalid", password: "x", callbackUrl: "/en" }),
    });
    expect(res.headers.get("location")!.startsWith("https://www.mkan.sd/login")).toBe(true);
  });
});
