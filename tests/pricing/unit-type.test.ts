import { describe, expect, it } from "vitest";
import { furnishedFromText, hasOwnGate, inferUnitType } from "@/lib/pricing/unit-type-pure";

const t = (title: string, extra: Partial<Parameters<typeof inferUnitType>[0]> = {}) => inferUnitType({ title, ...extra }).type;

describe("inferUnitType — real titles", () => {
  it("K6972 is a room although stored as Villa", () => {
    expect(inferUnitType({ title: "1-room house with bathroom in Gikondo", propertyType: "Villa", bedrooms: 1 }).type).toBe("room");
  });
  it("single / self-contained rooms", () => {
    expect(t("Single room with bathroom in Gikondo", { propertyType: "Rooms" })).toBe("room");
    expect(t("Single self-contained room in Masaka town")).toBe("room");
    expect(t("Single room self-contained in Kirumba, Masaka")).toBe("room");
    expect(t("Self-contained room in Kagarama, Kicukiro")).toBe("room");
    expect(t("1-bedroom room with parking in Kigali", { propertyType: "Rooms" })).toBe("room");
  });
  it("Kinyarwanda and French", () => {
    expect(t("Icyumba kiri i Remera")).toBe("room");
    expect(t("Chambre à louer à Kimironko")).toBe("room");
    expect(t("Icyumba na salon i Kicukiro")).toBe("room_salon");
    expect(t("Chambre salon à Nyamirambo")).toBe("room_salon");
    expect(t("Maison à louer à Kacyiru, 3 chambres")).toBe("house");
  });
  it("room and sitting room", () => {
    expect(t("Room and sitting room in Kanombe")).toBe("room_salon");
    expect(t("1 room + salon in Gikondo")).toBe("room_salon");
  });
  it("studio", () => {
    expect(t("Studio apartment fully furnished in Kagugu Batsinda")).toBe("studio");
    expect(t("Furnished studio for rent in Nyamirambo Gatare")).toBe("studio");
  });
  it("apartments", () => {
    expect(t("2-bedroom furnished apartment in Gikondo")).toBe("apartment");
    expect(t("Kigali Luxury 1-Bedroom Apartment for Rent in Kimihurura")).toBe("apartment");
    expect(t("Kigali Fully Furnished 3-Bedroom House for Rent in Gikondo", { propertyType: "Apartment" })).toBe("house");
  });
  it("houses and N-room homes are not rooms", () => {
    expect(t("4-room house in Kagarama, Kicukiro", { bedrooms: 4 })).toBe("house");
    expect(t("2-room home in Nyanza Karembure, Kicukiro", { propertyType: "Rooms", bedrooms: 2 })).toBe("house");
    expect(t("3-bedroom house for rent in Kagarama, Kigali", { bedrooms: 3 })).toBe("house");
    expect(t("🏡 Modern 3BR Self-Compound House for Rent in Niboye")).toBe("house");
  });
  it("villa needs three bedrooms", () => {
    expect(t("4-bedroom villa in Kimironko", { bedrooms: 4 })).toBe("villa");
    expect(t("1-bedroom villa in Kanombe, Kigali", { bedrooms: 1 })).toBe("house");
  });
  it("falls back to the description, propertyType, then bedrooms", () => {
    expect(inferUnitType({ title: "For rent in Remera", description: "A self-contained room with a bathroom", bedrooms: null }).rule).toBe("description:room");
    expect(inferUnitType({ title: "For rent in Remera", propertyType: "Apartment" }).type).toBe("apartment");
    expect(inferUnitType({ title: "For rent in Remera", bedrooms: 4 }).type).toBe("house");
  });
  it("a description's living room does not make a room_salon or room", () => {
    expect(inferUnitType({ title: "2-bedroom apartment in Rebero", description: "It has a living room and a bedroom", bedrooms: 2 }).type).toBe("apartment");
  });
});

describe("flags", () => {
  it("own gate", () => {
    expect(hasOwnGate({ title: "1-bedroom self-compound home in Gikondo" })).toBe(true);
    expect(hasOwnGate({ title: "2-bedroom apartment in Rebero" })).toBe(false);
  });
  it("furnished from words", () => {
    expect(furnishedFromText({ title: "Unfurnished 1-bedroom house" })).toBe(false);
    expect(furnishedFromText({ title: "Furnished studio" })).toBe(true);
    expect(furnishedFromText({ title: "1-bedroom apartment" })).toBeNull();
  });
});
