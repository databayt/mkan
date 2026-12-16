import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    listing: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
    $queryRaw: vi.fn().mockResolvedValue([]),
  },
}));

// Pass-through, but remember the arguments every cached reader is called with.
const cachedCalls: unknown[][] = [];
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
  unstable_cache: vi.fn(
    (fn: (...args: unknown[]) => unknown) =>
      (...args: unknown[]) => {
        cachedCalls.push(args);
        return fn(...args);
      }
  ),
}));

import { db } from "@/lib/db";
import { listingFilterSchema } from "@/lib/schemas/search-schema";
import {
  buildSearchWhere,
  getHomeListingsFor,
  locationSuggestionsFor,
  popularLocationsFor,
  searchListingsFor,
  zoneSuggestionsFor,
} from "@/lib/search-queries";

const mockDb = vi.mocked(db);
const parse = (f: Record<string, unknown>) => listingFilterSchema.parse(f);

let saved: string | undefined;
beforeEach(() => {
  vi.clearAllMocks();
  cachedCalls.length = 0;
  saved = process.env.MKAN_RW_LIVE;
  delete process.env.MKAN_RW_LIVE;
});
afterEach(() => {
  if (saved === undefined) delete process.env.MKAN_RW_LIVE;
  else process.env.MKAN_RW_LIVE = saved;
});

const countryOf = (where: { location?: unknown }) =>
  (where.location as { country?: { equals: string } } | undefined)?.country;

describe("buildSearchWhere: country condition", () => {
  it("SD with the switch off adds no country condition", () => {
    expect(buildSearchWhere(parse({}), "SD").location).toBeUndefined();
    expect(countryOf(buildSearchWhere(parse({ location: "Port Sudan" }), "SD"))).toBeUndefined();
  });

  it("SD with MKAN_RW_LIVE=1 filters to Sudan", () => {
    process.env.MKAN_RW_LIVE = "1";
    expect(countryOf(buildSearchWhere(parse({}), "SD"))).toEqual({ equals: "Sudan" });
  });

  it("RW always filters to Rwanda", () => {
    expect(countryOf(buildSearchWhere(parse({}), "RW"))).toEqual({ equals: "Rwanda" });
    process.env.MKAN_RW_LIVE = "1";
    expect(countryOf(buildSearchWhere(parse({}), "RW"))).toEqual({ equals: "Rwanda" });
  });

  it("survives a location text, a nearby centre and viewport bounds", () => {
    const text = buildSearchWhere(parse({ location: "Kigali" }), "RW");
    expect(countryOf(text)).toEqual({ equals: "Rwanda" });
    expect((text.location as { OR?: unknown[] }).OR?.length).toBeGreaterThan(0);

    const near = buildSearchWhere(parse({ lat: -1.95, lng: 30.06 }), "RW");
    expect(countryOf(near)).toEqual({ equals: "Rwanda" });
    expect((near.location as { latitude?: unknown }).latitude).toBeDefined();

    const box = buildSearchWhere(
      parse({ location: "Remera", lat: -1.95, lng: 30.06, minLat: -2, maxLat: -1.9, minLng: 30, maxLng: 30.1 }),
      "RW"
    );
    expect(countryOf(box)).toEqual({ equals: "Rwanda" });
    expect((box.location as { latitude?: unknown; OR?: unknown }).latitude).toBeDefined();
    expect((box.location as { OR?: unknown }).OR).toBeDefined();
  });

  it("RW never gets a Port Sudan zone clause", () => {
    // The typed text is searched as a plain term; none of the gazetteer branches (zone key equals, the
    // Port Sudan city/state/Arabic alias set, the zoneKey IN list) may appear.
    for (const location of ["Port Sudan", "port sudan", "بورتسودان", "Red Sea", "Hayy Al Aghareeq"]) {
      const w = buildSearchWhere(parse({ location }), "RW");
      const or = (w.location as { OR: Record<string, { contains?: string; equals?: string; in?: string[] }>[] }).OR;
      expect(or).toHaveLength(5);
      for (const clause of or) {
        const cond = Object.values(clause)[0];
        expect(cond.contains).toBe(location);
        expect(cond.equals).toBeUndefined();
        expect(cond.in).toBeUndefined();
      }
    }
  });

  it("SD keeps the Port Sudan zone clause", () => {
    expect(JSON.stringify(buildSearchWhere(parse({ location: "Port Sudan" }), "SD"))).toContain("Port Sudan");
  });

  it("RW matches a Kigali zone by its slug path", () => {
    const where = buildSearchWhere(parse({ location: "Remera" }), "RW");
    // The columns a Kigali home's zone lives in; zoneKey holds only its district.
    expect(where.location).toMatchObject({
      OR: expect.arrayContaining([
        { neighbourhood: { startsWith: "gasabo/remera/" } },
        { sector: "gasabo/remera" },
      ]),
    });
    expect(buildSearchWhere(parse({ location: "gasabo/remera" }), "RW")).toEqual(where);
  });

  it("RW: a zone beside the city name narrows to the zone, the city alone does not", () => {
    expect(JSON.stringify(buildSearchWhere(parse({ location: "Remera, Kigali" }), "RW"))).not.toContain('"city"');
    expect(JSON.stringify(buildSearchWhere(parse({ location: "Kigali" }), "RW"))).toContain('"city"');
  });
});

describe("cached readers get the country in their arguments", () => {
  it("passes country first to every cached reader", async () => {
    await getHomeListingsFor("RW", 5);
    await locationSuggestionsFor("RW", "kig", 5);
    await popularLocationsFor("RW", 5);
    await zoneSuggestionsFor("RW");
    await searchListingsFor("RW", { take: 1 }, "en");
    for (const args of cachedCalls) expect(args[0]).toBe("RW");
    // listing page + count are cached readers too
    expect(cachedCalls.length).toBeGreaterThanOrEqual(6);
  });

  it("the home reader filters by Rwanda for RW and not at all for SD with the switch off", async () => {
    await getHomeListingsFor("RW");
    expect(mockDb.listing.findMany.mock.calls[0][0]).toMatchObject({
      where: { location: { country: { equals: "Rwanda" } } },
    });
    mockDb.listing.findMany.mockClear();
    await getHomeListingsFor("SD");
    expect(mockDb.listing.findMany.mock.calls[0][0]).toMatchObject({
      where: { isPublished: true, draft: false },
    });
    expect((mockDb.listing.findMany.mock.calls[0][0] as { where: object }).where).not.toHaveProperty("location");
  });

  it("raw readers bind the country value only when it filters", async () => {
    await popularLocationsFor("RW", 5);
    const rwValues = (mockDb.$queryRaw.mock.calls[0] as unknown[]).flatMap((a) => (a as { values?: unknown[] }).values ?? [a]);
    expect(JSON.stringify(rwValues)).toContain("Rwanda");
    mockDb.$queryRaw.mockClear();
    await popularLocationsFor("SD", 5);
    expect(JSON.stringify(mockDb.$queryRaw.mock.calls[0])).not.toContain("Sudan");
  });

  it("RW suggestions skip the Port Sudan zone enrichment", async () => {
    mockDb.$queryRaw.mockResolvedValue([] as never);
    const rw = await locationSuggestionsFor("RW", "port sudan", 5);
    expect(rw).toEqual([]);
    const sd = await locationSuggestionsFor("SD", "port sudan", 5);
    expect(sd.length).toBeGreaterThan(0);
  });

  it("a monthly rent sent as a thirtieth reaches the integer columns as whole numbers", () => {
    const where = buildSearchWhere({ priceMin: 100_000 / 30, priceMax: 250_000 / 30 } as never, "RW");
    expect(where.AND).toEqual([
      {
        OR: [
          { pricePerNight: { gte: 3334, lte: 8333 } },
          { rentPeriod: "MONTHLY", priceMonth: { gte: 100_000, lte: 250_000 } },
        ],
      },
    ]);
  });
});
