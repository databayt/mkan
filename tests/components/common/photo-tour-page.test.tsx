// @vitest-environment jsdom
// databayt/mkan#54 / #169: /listings/[id]/photos only forwards to the room page's photo-tour dialog.
import { describe, it, expect, vi } from "vitest";

const redirect = vi.fn();
vi.mock("next/navigation", () => ({ redirect: (...a: unknown[]) => redirect(...a) }));

import PhotoTourRedirect from "@/app/[lang]/listings/[id]/photos/page";

describe("photo tour route", () => {
  it("redirects to the room page with the code as-is and the tour open", async () => {
    await PhotoTourRedirect({ params: Promise.resolve({ lang: "ar", id: "1002-01" }) });
    expect(redirect).toHaveBeenCalledWith("/ar/listings/1002-01?modal=PHOTO_TOUR_SCROLLABLE");
  });

  it("keeps a percent-encoded segment encoded", async () => {
    redirect.mockClear();
    await PhotoTourRedirect({ params: Promise.resolve({ lang: "en", id: "tiktok%3A123" }) });
    expect(redirect).toHaveBeenCalledWith("/en/listings/tiktok%3A123?modal=PHOTO_TOUR_SCROLLABLE");
  });
});
