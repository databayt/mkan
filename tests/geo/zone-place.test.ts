import { describe, expect, it } from "vitest";
import { zoneLabel, zonePlace } from "@/lib/geo/zone";

describe("the place line on a home", () => {
  it("never calls a Kigali district Sudan", () => {
    for (const lang of ["en", "fr", "rw", "ar"]) {
      for (const key of ["KIGALI_GASABO", "KIGALI_KICUKIRO", "KIGALI_NYARUGENGE"]) {
        const label = zoneLabel(key, lang);
        expect(label, `${key} ${lang}`).toBeTruthy();
        expect(label).not.toMatch(/sudan|soudan|السودان/i);
      }
      expect(zoneLabel("KIGALI_UNKNOWN", lang)).toBeNull();
    }
  });

  it("names the most exact area, then the city", () => {
    const home = { city: "Kigali", zoneKey: "KIGALI_GASABO", sector: "gasabo/remera", neighbourhood: "gasabo/remera/nyarutarama" };
    expect(zonePlace(home, "fr")).toBe("Nyarutarama, Kigali");
    expect(zonePlace({ ...home, neighbourhood: null }, "en")).toBe("Remera, Kigali");
    expect(zonePlace({ city: "Kigali", zoneKey: "KIGALI_GASABO" }, "rw")).toBe("Gasabo, Kigali");
    expect(zonePlace({ city: "Kigali", zoneKey: null }, "en")).toBeNull();
  });

  it("keeps Port Sudan areas, with the Arabic comma only in Arabic", () => {
    expect(zonePlace({ city: "Port Sudan", zoneKey: "digna" }, "en")).toMatch(/^.+, Port Sudan$/);
    expect(zonePlace({ city: "بورتسودان", zoneKey: "digna" }, "ar")).toMatch(/^.+، بورتسودان$/);
  });

  it("has no name for a key nobody knows, so a Port Sudan home never reads 'Sudan, Port Sudan'", () => {
    expect(zoneLabel("portsudan", "en")).toBeNull();
    expect(zonePlace({ city: "Port Sudan", zoneKey: "portsudan" }, "en")).toBeNull();
    expect(zoneLabel("KHARTOUM", "en")).toBe("Khartoum");
  });
});
