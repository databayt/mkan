// @vitest-environment jsdom
// A home with no reviews shows no star and no number anywhere on the room page (databayt/mkan#168).
import { describe, it, expect, vi, beforeAll } from "vitest";
import { render } from "@testing-library/react";
import React from "react";

vi.mock("@/components/internationalization/dictionary-context", () => ({ useDictionary: () => ({}) }));
vi.mock("@/components/internationalization/use-dictionary", () => ({ useDictionary: () => ({}) }));
vi.mock("@/components/internationalization/use-locale", () => ({ useLocale: () => ({ locale: "en" }) }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useParams: () => ({ lang: "en" }), useRouter: () => ({}) }));
vi.mock("@/components/favorites/favorites-context", () => ({ useFavorites: () => ({ ready: true, isFavorite: () => false, toggle: () => {} }) }));
vi.mock("@/lib/actions/booking-actions", () => ({ getBlockedDates: () => Promise.resolve([]) }));
vi.mock("@/lib/analytics/beacon", () => ({ trackEvent: vi.fn() }));
vi.mock("@/components/atom/property-image", () => ({ PropertyImage: () => null }));
vi.mock("@/components/atom/property-info", () => ({ default: () => null }));
vi.mock("@/components/listings/amenity-viewer", () => ({ default: () => null }));
vi.mock("@/components/atom/property-reserve", () => ({ default: () => null }));
vi.mock("@/components/listings/availability-calendar", () => ({ default: () => null }));
vi.mock("@/lib/report-client/actions", () => ({ submitReport: vi.fn() }));

import ListingDetailsClient from "@/components/listing-details-client";
import type { Listing } from "@/types/listing";

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

const listing = {
  id: 1,
  code: "1002-01",
  title: "A home",
  description: "d",
  pricePerNight: 100,
  photoUrls: ["a.jpg"],
  averageRating: null,
  numberOfReviews: 0,
  postedDate: null,
  draft: false,
  isPublished: true,
  location: null,
  host: { id: "h", email: "h@x.org", phoneNumber: null, username: "h" },
} as unknown as Listing;

describe("room page without reviews", () => {
  it("renders no star glyph and no rating number", () => {
    const { container } = render(<ListingDetailsClient listing={listing} />);
    // RatingStar's path starts "m15.1 1.58"; the title row's old star was a 16px path too.
    expect(container.innerHTML).not.toContain("m15.1 1.58");
    expect(container.textContent).not.toMatch(/4\.5|★/);
    expect(container.textContent).not.toMatch(/reviews/i);
  });
});
