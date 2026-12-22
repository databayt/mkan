import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/components/internationalization/en.json";

const homes = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("@/lib/actions/user-actions", () => ({
  getTenantFavorites: async () => homes.list,
  addFavoriteProperty: vi.fn(),
  removeFavoriteProperty: vi.fn(),
}));
vi.mock("@/components/translation/localize", () => ({ localizeListings: async (x: unknown) => x }));
vi.mock("@/components/internationalization/dictionaries", () => ({ getDictionary: async () => en }));
vi.mock("@/components/internationalization/dictionary-context", () => ({ useDictionary: () => en }));
vi.mock("@/components/internationalization/use-locale", () => ({ useLocale: () => ({ locale: "en" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }), usePathname: () => "/en" }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null }) }));

import FavoritesContent from "@/app/[lang]/(dashboard)/tenants/favorites/content";

describe("wishlists", () => {
  beforeEach(() => { homes.list = []; });

  it("shows a broker home's rent per month, never 0 a night", async () => {
    homes.list = [{ id: 7, code: null, sourceListingId: "tiktok:1", title: "Villa in Remera", rentPeriod: "MONTHLY", priceMonth: 450000, pricePerNight: null, currency: "RWF", photoUrls: [], bedrooms: 3, bathrooms: 2, location: { city: "Kigali" } }];
    const { container } = render(await FavoritesContent({ lang: "en" }));
    expect(container.textContent).toMatch(/450,000\s*month/);
    expect(container.textContent).not.toMatch(/night/);
  });

  it("says so when nothing is saved, and leads to the search", async () => {
    render(await FavoritesContent({ lang: "en" }));
    expect(screen.getByText("No favorites yet")).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toBe("/en/search");
  });
});
