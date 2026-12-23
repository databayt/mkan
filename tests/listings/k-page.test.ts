import { describe, expect, it } from "vitest";

import { aboutText, amenityKeys, approxPoint, bedroomPhotos } from "@/app/[lang]/k/[ref]/k-pure";

const made = (name: string) => `https://cdn.databayt.org/mkan/uploads/tiktok/1/photos/202612181429/${name}.webp`;

describe("approxPoint", () => {
  it("rounds to the grid so the door never leaves the server", () => {
    expect(approxPoint({ latitude: -1.96013, longitude: 30.04287 })).toEqual({ latitude: -1.96, longitude: 30.045 });
  });

  it("is null without a real point", () => {
    expect(approxPoint(null)).toBeNull();
    expect(approxPoint({ latitude: 0, longitude: 0 })).toBeNull();
    expect(approxPoint({ latitude: null, longitude: 30 })).toBeNull();
    expect(approxPoint({ latitude: Number.NaN, longitude: 30 })).toBeNull();
  });
});

describe("amenityKeys", () => {
  it("adds true flags once and never claims from a false default", () => {
    expect(amenityKeys({ amenities: ["Parking", "Kitchen"], isParkingIncluded: true, isPetsAllowed: false, furnished: null })).toEqual(["Parking", "Kitchen"]);
    expect(amenityKeys({ amenities: [], isPetsAllowed: true, furnished: false })).toEqual(["PetsAllowed", "Unfurnished"]);
    expect(amenityKeys({ furnished: true })).toEqual(["Furnished"]);
    expect(amenityKeys({})).toEqual([]);
  });
});

describe("bedroomPhotos", () => {
  const urls = [made("living-1"), made("bedroom-1"), made("bedroom-2"), "https://cdn.databayt.org/mkan/uploads/tiktok/1/3.jpg"];

  it("takes only pictures named as a bedroom, no more than the home has", () => {
    expect(bedroomPhotos(urls, 1)).toEqual([made("bedroom-1")]);
    expect(bedroomPhotos(urls, 3)).toEqual([made("bedroom-1"), made("bedroom-2")]);
    expect(bedroomPhotos(urls, null)).toEqual([made("bedroom-1")]);
    expect(bedroomPhotos([made("living-1")], 2)).toEqual([]);
  });
});

describe("aboutText", () => {
  it("leaves out the sentences that lead to the broker or name an agency", () => {
    expect(aboutText("A furnished 3-bedroom house in Rusororo, Kigali, with a garden. Contact Jump Real Estate via phone or WhatsApp.")).toBe("A furnished 3-bedroom house in Rusororo, Kigali, with a garden.");
    expect(aboutText("Contact the broker via phone.")).toBeNull();
    expect(aboutText(null)).toBeNull();
    expect(aboutText('<html><body><p>Kibagabaga unfurnished house for rent </p><ol><li data-list="bullet">4 bedrooms</li></ol></body></html>')).toBe("Kibagabaga unfurnished house for rent\n\n4 bedrooms");
  });
});
