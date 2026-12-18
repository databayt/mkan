// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  GUEST_LIMITS,
  LAST_SEARCH_KEY,
  cleanSearch,
  datesLabel,
  lastSearchHref,
  loadLastSearch,
  localDate,
  parseStored,
  saveLastSearch,
  searchToSave,
} from "@/components/site/home/last-search";
import { SEARCH_CONFIG } from "@/lib/schemas/search-schema";
import { tabOf } from "@/hooks/use-active-tab";

const TODAY = "2026-12-18";

describe("what is saved", () => {
  it("keeps the query a search form writes", () => {
    expect(
      searchToSave({ location: " Kigali ", checkIn: "2026-12-20", checkOut: "2026-12-25", guests: "3", adults: "2", children: "1", infants: "0", pets: "1" })
    ).toEqual({ location: "Kigali", checkIn: "2026-12-20", checkOut: "2026-12-25", guests: 3, adults: 2, children: 1, infants: 0, pets: 1 });
  });
  it("skips Nearby (coordinates are never stored) and a search with no place", () => {
    expect(searchToSave({ location: "Kigali", lat: "-1.9", lng: "30.1" })).toBeNull();
    expect(searchToSave({ lat: "-1.9", lng: "30.1" })).toBeNull();
    expect(searchToSave({ location: "  " })).toBeNull();
    expect(searchToSave({})).toBeNull();
  });
  it("never stores anything but the known params", () => {
    expect(Object.keys(cleanSearch({ location: "Remera", utm: "x", token: "secret" }) ?? {})).toEqual(["location"]);
  });
});

describe("what is read back", () => {
  it("round-trips through storage JSON", () => {
    const s = { location: "gasabo/remera", checkIn: "2026-12-20", checkOut: "2026-12-22", guests: 2, adults: 2 };
    expect(parseStored(JSON.stringify(s), TODAY)).toEqual(s);
  });
  it("drops both dates when the stay has started, and keeps the place", () => {
    expect(parseStored(JSON.stringify({ location: "Kigali", checkIn: "2026-12-17", checkOut: "2026-12-20", guests: 2 }), TODAY)).toEqual({ location: "Kigali", guests: 2 });
  });
  it("keeps a stay that starts today", () => {
    expect(parseStored(JSON.stringify({ location: "Kigali", checkIn: TODAY, checkOut: "2026-12-20" }), TODAY)?.checkIn).toBe(TODAY);
  });
  it("drops both dates when they are out of order, equal, one-sided or not real days", () => {
    for (const d of [
      { checkIn: "2026-12-25", checkOut: "2026-12-20" },
      { checkIn: "2026-12-25", checkOut: "2026-12-25" },
      { checkIn: "2026-12-25" },
      { checkIn: "2026-02-30", checkOut: "2026-03-05" },
      { checkIn: "soon", checkOut: "later" },
    ])
      expect(parseStored(JSON.stringify({ location: "Kigali", ...d }), TODAY)).toEqual({ location: "Kigali" });
  });
  it("is nothing for corrupt or foreign storage", () => {
    for (const raw of [null, "", "{not json", "null", "[]", "42", '"Kigali"', "{}", JSON.stringify({ location: 7 }), JSON.stringify({ location: "K", lat: 1, lng: 2 })])
      expect(parseStored(raw, TODAY), String(raw)).toBeNull();
  });
  it("clamps guest numbers to the form's ceilings and drops nonsense", () => {
    const s = parseStored(JSON.stringify({ location: "K", guests: 999, adults: 99, children: 99, infants: 99, pets: 99 }), TODAY);
    expect(s).toEqual({ location: "K", ...GUEST_LIMITS });
    expect(cleanSearch({ location: "K", guests: -3, adults: "abc", children: 1.9 })).toEqual({ location: "K", children: 1 });
  });
  it("keeps the ceilings the search form uses", () => {
    expect(GUEST_LIMITS).toMatchObject({
      guests: SEARCH_CONFIG.MAX_GUESTS,
      adults: SEARCH_CONFIG.MAX_ADULTS,
      children: SEARCH_CONFIG.MAX_CHILDREN,
      infants: SEARCH_CONFIG.MAX_INFANTS,
    });
  });
  it("caps a very long place", () => {
    expect(cleanSearch({ location: "x".repeat(5000) })?.location).toHaveLength(200);
  });
});

describe("the action's input (no 'today': the server never judges a past date)", () => {
  it("accepts a clean search and rejects the rest", () => {
    expect(cleanSearch({ location: "Kigali", checkIn: "2026-12-20", checkOut: "2026-12-22", guests: 2 })).toEqual({ location: "Kigali", checkIn: "2026-12-20", checkOut: "2026-12-22", guests: 2 });
    expect(cleanSearch({ location: "", guests: 2 })).toBeNull();
    expect(cleanSearch(undefined)).toBeNull();
    expect(cleanSearch({ location: "K", checkIn: "x'; DROP", checkOut: "y" })).toEqual({ location: "K" });
  });
});

describe("href", () => {
  it("writes the params the search forms write", () => {
    const href = lastSearchHref("en", { location: "Kigali", checkIn: "2026-12-20", checkOut: "2026-12-22", guests: 3, adults: 2, children: 1, infants: 0, pets: 1 });
    const u = new URL(href, "https://x.test");
    expect(u.pathname).toBe("/en/search");
    expect(Object.fromEntries(u.searchParams)).toEqual({ location: "Kigali", checkIn: "2026-12-20", checkOut: "2026-12-22", guests: "3", adults: "2", children: "1", infants: "0", pets: "1" });
  });
  it("leaves out what was not chosen, and encodes the place", () => {
    expect(lastSearchHref("ar", { location: "gasabo/remera" })).toBe("/ar/search?location=gasabo%2Fremera");
    expect(lastSearchHref("en", { location: "K", guests: 0, adults: 0 })).toBe("/en/search?location=K");
  });
});

describe("dates", () => {
  it("reads a day as a local day: it never shifts", () => {
    expect(localDate(new Date(2026, 11, 18, 23, 59))).toBe("2026-12-18");
    expect(datesLabel("2026-12-18", "2026-12-20", "en")).toMatch(/Dec\s*18\s*[–-]\s*20/);
  });
  it("is empty for what is not a date", () => {
    expect(datesLabel("x", "y", "en")).toBe("");
  });
});

describe("storage wrappers", () => {
  it("survive storage that throws", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("blocked");
        },
        setItem: () => {
          throw new Error("full");
        },
      },
    });
    expect(loadLastSearch()).toBeNull();
    expect(() => saveLastSearch({ location: "K" })).not.toThrow();
    vi.unstubAllGlobals();
  });
  it("save then load", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } });
    saveLastSearch({ location: "Kigali", guests: 2 });
    expect(store.has(LAST_SEARCH_KEY)).toBe(true);
    expect(loadLastSearch()).toEqual({ location: "Kigali", guests: 2 });
    vi.unstubAllGlobals();
  });
});

describe("tabOf", () => {
  it("Homes is /homes, /listings and anything under them", () => {
    for (const p of ["/en/homes", "/ar/homes", "/en/listings", "/en/listings/1004-01", "/en/search"]) expect(tabOf(p), p).toBe("homes");
  });
  it("the other tabs and the home page", () => {
    expect(tabOf("/en")).toBe("all");
    expect(tabOf("/en/country-rw")).toBe("all");
    expect(tabOf("/en/hotels")).toBe("hotels");
    expect(tabOf("/en/experiences")).toBe("experiences");
    expect(tabOf("/en/services")).toBe("services");
    expect(tabOf(null)).toBe("all");
  });
});
