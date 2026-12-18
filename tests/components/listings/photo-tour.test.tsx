// @vitest-environment jsdom
// databayt/mkan#169: the photo tour groups photos by room, or shows one "All photos" section.
import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import React from "react";

const dict = {
  listings: {
    photoTour: {
      heading: "Photo tour",
      photoAlt: "{label} photo {number}",
      back: "Back to the home",
      allPhotos: "All photos",
      photoCount: "{n} photos",
      numbered: "{room} {n}",
      rooms: { kitchen: "Kitchen", bedroom: "Bedroom", living_room: "Living room" },
    },
  },
  property: { contactHost: { call: "Call" } },
  rental: { listing: { share: "Share", save: "Save" } },
};
let params = new URLSearchParams();
vi.mock("@/components/internationalization/dictionary-context", () => ({ useDictionary: () => dict }));
vi.mock("@/components/internationalization/use-locale", () => ({ useLocale: () => ({ locale: "en" }) }));
vi.mock("next/navigation", () => ({ useSearchParams: () => params }));
vi.mock("@/lib/analytics/beacon", () => ({ trackEvent: vi.fn() }));
vi.mock("@/components/atom/property-image", () => ({
  // eslint-disable-next-line @next/next/no-img-element
  PropertyImage: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));

import PhotoTourDialog, { PhotoTourContent } from "@/components/listings/photo-tour";

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

const noop = () => {};

describe("PhotoTourContent", () => {
  it("groups photos under their rooms, with a thumbnail and a count per room", () => {
    const photos = ["k1", "b1", "k2", "x1"];
    const rooms = { k1: { room: "kitchen" }, k2: { room: "kitchen" }, b1: { room: "bedroom", n: 2 } };
    render(<PhotoTourContent photos={photos} photoRooms={rooms} onClose={noop} />);
    expect(screen.getByRole("heading", { level: 1, name: "Photo tour" })).toBeInTheDocument();
    const kitchen = screen.getByRole("region", { name: "Kitchen" });
    expect(within(kitchen).getByText("2 photos")).toBeInTheDocument();
    expect(within(kitchen).getAllByRole("img")).toHaveLength(2);
    expect(screen.getByRole("region", { name: "Bedroom 2" })).toBeInTheDocument();
    // the unlabelled photo is its own "All photos" section
    expect(screen.getByRole("region", { name: "All photos" })).toBeInTheDocument();
    // thumbnail strip: one button per room section
    expect(screen.getAllByRole("button", { name: /Kitchen|Bedroom 2|All photos/ })).toHaveLength(3);
  });

  it("a single unlabelled section is headed All photos, with no thumbnails or count", () => {
    const { container } = render(<PhotoTourContent photos={["a", "b", "c"]} photoRooms={null} onClose={noop} />);
    expect(screen.getByRole("heading", { level: 2, name: "All photos" })).toBeInTheDocument();
    expect(container.querySelector(".tour-thumbs")).toBeNull();
    expect(screen.queryByText("3 photos")).toBeNull();
  });

  it("offers the call button only when there is a phone", () => {
    const { rerender } = render(<PhotoTourContent photos={["a"]} photoRooms={null} onClose={noop} />);
    expect(screen.queryByRole("link", { name: "Call" })).toBeNull();
    rerender(<PhotoTourContent photos={["a"]} photoRooms={null} phone="+250700" onClose={noop} />);
    expect(screen.getByRole("link", { name: "Call" })).toHaveAttribute("href", "tel:+250700");
  });
});

describe("PhotoTourDialog", () => {
  it("is open exactly when ?modal=PHOTO_TOUR_SCROLLABLE is in the URL", () => {
    params = new URLSearchParams("modal=PHOTO_TOUR_SCROLLABLE&checkIn=2026-12-20");
    const { unmount } = render(<PhotoTourDialog photos={["a"]} photoRooms={null} />);
    expect(screen.getByRole("dialog", { name: "Photo tour" })).toBeInTheDocument();
    unmount();
    params = new URLSearchParams("checkIn=2026-12-20");
    render(<PhotoTourDialog photos={["a"]} photoRooms={null} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
