// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

/** The redirect callback keeps a login/logout started by a server action on the host the visitor is on. */
vi.hoisted(() => {
  Object.assign(process.env, {
    NEXTAUTH_URL: "https://www.mkan.sd",
    AUTH_SECRET: "test-secret-at-least-32-characters-long!!",
    NEXTAUTH_SECRET: "test-secret-at-least-32-characters-long!!",
  });
});
const visitor = vi.hoisted(() => ({ origin: null as string | null }));
vi.mock("@/lib/country-server", () => ({ visitorOrigin: async () => visitor.origin }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/env-check", () => ({ validateEnv: () => undefined }));
vi.mock("@/components/auth/user", () => ({ getUserById: vi.fn() }));
vi.mock("@/components/auth/verification/2f-confirmation", () => ({ getTwoFactorConfirmationByUserId: vi.fn() }));
vi.mock("@/components/auth/account", () => ({ getAccountByUserId: vi.fn() }));

import { authOptions } from "../../auth";

const redirect = (url: string, baseUrl = "https://www.mkan.sd") =>
  authOptions.callbacks!.redirect!({ url, baseUrl });

describe("redirect callback", () => {
  it("Rwanda visitor: a relative path stays on www.mkan.rw", async () => {
    visitor.origin = "https://www.mkan.rw";
    expect(await redirect("/en/hosting/listings")).toBe("https://www.mkan.rw/en/hosting/listings");
  });
  it("Rwanda visitor: an absolute .sd URL (built from NEXTAUTH_URL) is moved to www.mkan.rw", async () => {
    visitor.origin = "https://www.mkan.rw";
    expect(await redirect("https://www.mkan.sd/en/hosting?x=1#a")).toBe("https://www.mkan.rw/en/hosting?x=1#a");
  });
  it("Rwanda visitor: same-origin URLs pass, foreign ones fall back to the host's own base", async () => {
    visitor.origin = "https://www.mkan.rw";
    expect(await redirect("https://www.mkan.rw/en")).toBe("https://www.mkan.rw/en");
    expect(await redirect("https://evil.example/phish")).toBe("https://www.mkan.rw");
    expect(await redirect("javascript:alert(1)")).toBe("https://www.mkan.rw");
  });
  it("Sudan visitor, an unknown host, or no request: Auth.js's own default rule, unchanged", async () => {
    for (const origin of ["https://www.mkan.sd", null]) {
      visitor.origin = origin;
      expect(await redirect("/en/hosting")).toBe("https://www.mkan.sd/en/hosting");
      expect(await redirect("https://www.mkan.sd/en")).toBe("https://www.mkan.sd/en");
      expect(await redirect("https://evil.example/x")).toBe("https://www.mkan.sd");
    }
  });
});
