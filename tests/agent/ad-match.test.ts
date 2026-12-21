/**
 * Another account's TikTok ad, pasted or screenshotted by a tenant (2026-11-29). A scraped ad is found by its video
 * id, or by its account with the rent/size/area given; an ad Mkan never scraped gets "not with us yet" and homes like
 * it, never "I can't tell which home, there's no code". The database and the link follower are stubbed.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({
  db: { broker: { findMany: vi.fn() }, listingBroker: { findMany: vi.fn() }, tikTokPost: { findMany: vi.fn() }, listing: { findMany: vi.fn() } },
  expand: vi.fn(),
  byVideoId: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: h.db }));
vi.mock("@/components/agent/tiktok-link", () => ({ expandTikTokLink: h.expand, homeForVideoId: h.byVideoId }));

import { matchAdHints, resolveTikTokAd } from "@/components/agent/ad-match";
import { isOwnAccount, notWithUsText, pickAdCandidate, pickOwnPost, tiktokAccountOf } from "@/components/agent/ad-match-pure";

const rows = (...l: { id: number; price: number; beds: number; area: string }[]) => l.map((x) => ({ listing: { id: x.id, priceMonth: x.price, bedrooms: x.beds, location: { neighbourhood: x.area, address: x.area } } }));

beforeEach(() => {
  vi.clearAllMocks();
  h.byVideoId.mockResolvedValue(null);
  h.db.broker.findMany.mockResolvedValue([]);
  h.db.listingBroker.findMany.mockResolvedValue([]);
});

describe("a pasted TikTok link", () => {
  it("of a scraped ad pins that listing by the video id (a vt. short link is followed first)", async () => {
    h.expand.mockResolvedValue("https://www.tiktok.com/@kigali.homes/video/7512345678901234567");
    h.byVideoId.mockResolvedValue(5811);
    const r = await resolveTikTokAd("is this available? https://vt.tiktok.com/ZSabc123/");
    expect(h.expand).toHaveBeenCalledWith("https://vt.tiktok.com/ZSabc123/");
    expect(h.byVideoId).toHaveBeenCalledWith("7512345678901234567");
    expect(r).toMatchObject({ home: 5811, account: "kigali.homes", videoId: "7512345678901234567" });
  });

  it("not found by id: the account's own homes, narrowed by the rent and size said beside the link", async () => {
    h.expand.mockResolvedValue("https://www.tiktok.com/@kigali.homes/video/7512345678901234567");
    h.db.broker.findMany.mockResolvedValue([{ id: "b7", districts: ["KICUKIRO"], neighbourhoods: ["Kagarama"] }]);
    h.db.listingBroker.findMany.mockResolvedValue(rows({ id: 101, price: 150_000, beds: 2, area: "Kagarama" }, { id: 102, price: 300_000, beds: 3, area: "Kagarama" }));
    const r = await resolveTikTokAd("2 bedrooms 150k https://www.tiktok.com/@kigali.homes/video/7512345678901234567");
    expect(r?.home).toBe(101);
    // a handle in any case, with or without the @, is the same account
    expect(h.db.broker.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { OR: [expect.objectContaining({ tiktokHandle: { equals: "kigali.homes", mode: "insensitive" } }), expect.anything()] } }));
  });

  it("an ad that is none of ours: no home, and the area its broker works in", async () => {
    h.expand.mockResolvedValue("https://www.tiktok.com/@kigali.homes/video/7512345678901234567");
    h.db.broker.findMany.mockResolvedValue([{ id: "b7", districts: ["KICUKIRO"], neighbourhoods: ["Kagarama"] }]);
    h.db.listingBroker.findMany.mockResolvedValue(rows({ id: 101, price: 150_000, beds: 2, area: "Kagarama" }, { id: 102, price: 300_000, beds: 3, area: "Kagarama" }));
    const r = await resolveTikTokAd("https://www.tiktok.com/@kigali.homes/video/7512345678901234567");
    expect(r).toMatchObject({ home: null, account: "kigali.homes", area: "Kagarama" });
  });

  it("a link that cannot be followed still resolves to 'not ours', not a throw", async () => {
    h.expand.mockResolvedValue(null);
    expect(await resolveTikTokAd("https://vt.tiktok.com/ZSdead/")).toMatchObject({ home: null, account: null, videoId: null });
    expect(await resolveTikTokAd("no link here")).toBeNull();
  });

  it("the answer is never 'no code': not with us yet, two like it, and we can ask that broker", () => {
    const withArea = notWithUsText("en", "Kagarama");
    expect(withArea).toMatch(/isn't with us yet/);
    expect(withArea).toMatch(/like it in Kagarama/);
    expect(withArea).toMatch(/ask that broker for you/);
    expect(notWithUsText("en")).toMatch(/Tell me the area and your budget/);
    for (const t of [withArea, notWithUsText("rw", "Kagarama"), notWithUsText("ar")]) expect(t).not.toMatch(/no code|couldn't match/i);
  });
});

describe("pickAdCandidate", () => {
  const c = [
    { id: 1, rent: 150_000, bedrooms: 2, area: "Kagarama" },
    { id: 2, rent: 300_000, bedrooms: 3, area: "Kabeza" },
  ];
  it("needs every given fact to fit and exactly one home to fit", () => {
    expect(pickAdCandidate(c, { rent: 148_000 })).toBe(1);
    expect(pickAdCandidate(c, { area: "kabeza" })).toBe(2);
    expect(pickAdCandidate(c, { rent: 150_000, bedrooms: 3 })).toBeNull();
    expect(pickAdCandidate([...c, { id: 3, rent: 150_000, bedrooms: 2, area: "Kagarama" }], { rent: 150_000 })).toBeNull();
  });
  it("with no facts, only an account with a single home names it", () => {
    expect(pickAdCandidate(c, {})).toBeNull();
    expect(pickAdCandidate([c[0]!], {})).toBe(1);
  });
  it("reads the account from a post URL", () => {
    expect(tiktokAccountOf("https://www.tiktok.com/@Kigali.Homes/video/751234567890")).toBe("kigali.homes");
    expect(tiktokAccountOf("https://vt.tiktok.com/ZSabc/")).toBeNull();
  });
});

describe("a screenshot of another account's ad", () => {
  it("its account and rent name our listing", async () => {
    h.db.broker.findMany.mockResolvedValue([{ id: "b7", districts: [], neighbourhoods: [] }]);
    h.db.listingBroker.findMany.mockResolvedValue(rows({ id: 101, price: 150_000, beds: 2, area: "Kagarama" }, { id: 102, price: 300_000, beds: 3, area: "Kagarama" }));
    expect(await matchAdHints({ brokerHandle: "@kigali.homes", rent: 150_000, area: "Kagarama" })).toEqual({ home: 101, note: null });
  });
  it("one that is none of ours says so to the turn", async () => {
    const r = await matchAdHints({ brokerHandle: "@someone.else", rent: 90_000 });
    expect(r.home).toBeNull();
    expect(r.note).toMatch(/not one of Mkan's homes yet/);
  });
  it("a screenshot with no account is left to the code or the words", async () => {
    expect(await matchAdHints({ rent: 90_000 })).toEqual({ home: null, note: null });
  });
});

describe("a screenshot of Mkan's own post (12-11..12-20: five tenants were told it was not ours)", () => {
  const posts = [
    { id: 7504, priceMonth: 400_000, bedrooms: 4, location: { address: "Idahenze", neighbourhood: null } },
    { id: 7201, priceMonth: 500_000, bedrooms: 4, location: { address: "Gahunga", neighbourhood: null } },
    { id: 7106, priceMonth: 400_000, bedrooms: 4, location: { address: "Kimironko", neighbourhood: null } },
    { id: 7300, priceMonth: 200_000, bedrooms: 3, location: { address: "Kanombe", neighbourhood: null } },
  ];
  beforeEach(() => {
    h.db.tikTokPost.findMany.mockResolvedValue(posts.map((p) => ({ listingId: p.id })));
    h.db.listing.findMany.mockResolvedValue(posts);
  });
  it.each([
    [{ rent: 400_000, bedrooms: 4, area: "Idahenze" }, 7504],
    [{ rent: 500_000, bedrooms: 4, area: "Gahanga" }, 7201],
    [{ rent: 200_000, bedrooms: 3, area: "Kanombe" }, 7300],
  ])("%o is found, however the area is spelled", async (hints, home) => {
    expect(await matchAdHints({ brokerHandle: "@Mkan", ...hints })).toEqual({ home, note: null });
  });
  it("two alike: asks, and never says it is not ours", async () => {
    const r = await matchAdHints({ brokerHandle: "@Mkan", rent: 400_000, bedrooms: 4 });
    expect(r.home).toBeNull();
    expect(r.note).toContain("Mkan's own");
    expect(r.note).not.toContain("is not one of");
  });
  it("our account in every way it is read; another's never", () => {
    expect([isOwnAccount("@Mkan"), isOwnAccount("mkan.rw"), isOwnAccount("@kigali.homes"), isOwnAccount(null)]).toEqual([true, true, false, false]);
    expect(pickOwnPost([], {})).toBeNull();
  });
});
