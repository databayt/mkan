import { describe, expect, it } from "vitest";
import {
  aboutMeMessage,
  availabilityMessage,
  nudgeMessage,
  availableAckMessage,
  greetName,
  offersReplyMenu,
  needSummary,
  pickPhrase,
  priceQuestionMessage,
  reAskMessage,
  takenAckMessage,
  viewingChosenMessage,
} from "@/components/agent/broker-message";
import { parseBrokerReply } from "@/components/agent/broker-reply";
import { EMPTY_REQUIREMENTS } from "@/components/agent/requirements";
import { planMirror } from "../../scripts/crm/tiktok-mirror";

const ad = (k: string) => `https://www.tiktok.com/@kigali.homes/video/${k}`;
const seeds = ["a", "b", "c", "d", "e", "f", "g", "h"];
/** What a message from Mkan must never carry: a renter's voice, a link to tap, a form. */
const POSING = /I'm looking|my family|I'm a student|one tap|tap here|form|reply with a number/i;

describe("broker message", () => {
  const need = needSummary({ ...EMPTY_REQUIREMENTS, bedrooms: 3, district: "KICUKIRO", maxPrice: 600_000, pricePeriod: "month", stay: "long" });

  it("states the need the way brokers write it, in Kinyarwanda for the form, and as Mkan tells it", () => {
    expect(need.en).toBe("a 3-bedroom, in Kicukiro, up to 600k");
    expect(need.rw).toBe("ibyumba 3, i Kicukiro, kugeza RWF 600,000 ku kwezi");
    expect(need.they).toBe("They're looking for a 3-bedroom in Kicukiro, up to 600k.");
    expect(needSummary({ ...EMPTY_REQUIREMENTS, bedrooms: 2, purpose: "family" }).they).toBe("They're looking for a 2-bedroom in Kigali. It's for a family.");
  });

  it("introduces Mkan in a broker's first message: who we are, the home, the ask, how to stop", () => {
    for (const k of seeds) {
      const t = availabilityMessage([{ title: "3-bed in Kagarama", link: ad(k) }], k, { introduce: true, name: "Eric", need: need.they });
      expect(t).toMatch(/^Hi Eric, I'm from Mkan, we bring tenants to Kigali brokers\./);
      expect(t).toContain("your 3-bed in Kagarama"); // the home in words; no link for one home
      expect(t).not.toContain(ad(k));
      expect(t).toContain(need.they);
      expect(t).toMatch(/Is it still free\?/);
      expect(t).toMatch(/free for them/);
      expect(t).toMatch(/Say stop and I won't write again\.$/);
      expect(t).not.toMatch(/Muraho/); // one language, never a Kinyarwanda + English wall
      expect(t).not.toMatch(POSING);
    }
    expect(availabilityMessage([{ title: "A", link: ad("1") }], "s", { introduce: true })).toMatch(/^Hi, I'm from Mkan/);
  });

  it("keeps later asks short, as Mkan, with the tenant's need and the one-digit answer as a soft hint", () => {
    const texts = seeds.map((k) => availabilityMessage([{ title: "A", link: ad(k) }], k, { introduce: false, name: "Eric", need: need.they }));
    texts.forEach((t, i) => {
      expect(t).toMatch(/client/); // broker to broker: a client of ours, never a tenant speaking
      expect(t).not.toContain(ad(seeds[i]!));
      expect(t).toContain(need.they);
      expect(offersReplyMenu(t)).toBe(false);
      expect(t).toMatch(/free for them|costs them nothing|free viewing/);
      expect(t).not.toMatch(/reply stop/);
      expect(t).not.toMatch(POSING);
      expect(t.length).toBeLessThan(330);
    });
    expect(new Set(texts.map((t) => t.replace(/https:\S+/, ""))).size).toBeGreaterThan(1);
  });

  it("asks about several ads in one message, links only", () => {
    const text = availabilityMessage([{ title: "A", link: ad("1") }, { title: "B", link: ad("2") }, { title: "A again", link: ad("1") }], "s", { introduce: false });
    expect(text).toMatch(/still (free|available)|Still (free|available)/);
    // "1" could mean either home: several homes get no digit menu.
    expect(offersReplyMenu(text)).toBe(false);
    expect(text).not.toMatch(/ref /);
    expect(text.match(/https:/g)).toHaveLength(2);
    expect(text).not.toMatch(/\+?\d{9,}|A again/);
  });

  it("writes one message in the broker's language: French, Kinyarwanda, else English", () => {
    const fr = availabilityMessage([{ title: "A", link: ad("1") }], "s", { introduce: true, lang: "FR" });
    expect(fr).toMatch(/^Bonjour, je suis de Mkan/);
    expect(fr).toMatch(/Dites stop et je n'écris plus\.$/);
    expect(fr).not.toMatch(/Muraho|Hi /);
    const rw = availabilityMessage([{ title: "A", link: ad("1") }], "s", { introduce: true, lang: "RW" });
    expect(rw).toMatch(/^Muraho, ndi uwa Mkan/);
    expect(rw).toMatch(/stop ntimwongere kubandikira\.$/);
    expect(rw).not.toMatch(/Hi |Is it/);
    expect(availabilityMessage([{ title: "A", link: ad("1") }], "s", { introduce: true, lang: "SW" })).toMatch(/^Hi, I'm from Mkan/);
    expect(rw).toContain("Iracyahari?");
    expect(fr).toContain("Est-elle toujours libre ?");
    // New asks offer no "reply 1 / 2" menu (2026-12-09); asks sent before it still read their digit.
    for (const lang of ["EN", "FR", "RW"]) for (const k of seeds) expect(offersReplyMenu(availabilityMessage([{ title: "A", link: ad(k) }], k, { introduce: false, lang }))).toBe(false);
    expect(offersReplyMenu("Is it still available? Reply 1 = still available, 2 = taken.")).toBe(true);
  });

  it("never sends a broker the wording they already had", () => {
    const first = availabilityMessage([{ title: "A", link: ad("1") }], "x", { introduce: false });
    for (const k of seeds) {
      const next = availabilityMessage([{ title: "A", link: ad("2") }], k, { introduce: false, previous: [first] });
      expect(next.replace(/https:\S+/, "")).not.toBe(first.replace(/https:\S+/, ""));
    }
    // After all four, the seeded one is used again rather than nothing.
    const all = ["I have a client", "client of ours likes", "any chance", "quick one"];
    expect(availabilityMessage([{ title: "A", link: ad("2") }], "x", { introduce: false, previous: all })).toMatch(/client/);
  });

  it("nudges in the broker's language, one language, never naming a person", () => {
    const one = nudgeMessage([ad("1"), ad("1")], "RW", "Eric");
    expect(one).toMatch(/^(Muraho Eric, hari amakuru kuri iyi nzu\?|Eric, iracyahari\?)/);
    expect(one).not.toMatch(/Hi /);
    expect(one.split(ad("1"))).toHaveLength(2);
    expect(offersReplyMenu(one)).toBe(false);
    const many = nudgeMessage([ad("1"), ad("2")], null);
    expect(many).toMatch(/these/);
    expect(offersReplyMenu(many)).toBe(false);
    expect(nudgeMessage([ad("1")], "FR")).toMatch(/^Bonjour/);
    expect(one + many).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("greets a person by name, never an agency, a handle or a flag", () => {
    expect(greetName("Eric")).toBe("Eric");
    expect(greetName("Marie Claire")).toBe("Marie Claire");
    for (const n of ["Ibra real estate 🇷🇼", "@kigali.homes", "Kigali Students Living Services", "", null]) expect(greetName(n)).toBeNull();
  });

  it("follows up as Mkan, with only what the tenant said", () => {
    expect(aboutMeMessage(need, "x")).toMatch(/^They're looking for a 3-bedroom in Kicukiro, up to 600k\. Is it still (available|free)\?$/);
    expect(aboutMeMessage(need, "x", true)).toMatch(/Are (they|these) still/);
    for (const k of seeds) {
      expect(availableAckMessage(k)).toMatch(/viewing/);
      expect(availableAckMessage(k)).not.toMatch(POSING);
      expect(takenAckMessage(k)).not.toMatch(POSING);
    }
    expect(reAskMessage("Hi", "x")).toMatch(/is it still available\?/i);
    expect(reAskMessage("Hello how are you?", "x")).toMatch(/^(Good|Fine)/);
    expect(priceQuestionMessage("x")).toMatch(/month/);
  });

  it("never uses an emoji in anything a broker reads", () => {
    const emoji = /\p{Extended_Pictographic}/u;
    const demand = needSummary({ ...EMPTY_REQUIREMENTS, bedrooms: 2, purpose: "family" });
    for (const k of seeds) {
      for (const t of [
        availabilityMessage([{ title: "A", link: ad(k) }], k, { introduce: true, name: "Ibra real estate 🇷🇼" }),
        availabilityMessage([{ title: "A", link: ad(k) }], k, { introduce: false }),
        availabilityMessage([{ title: "A", link: ad("1") }, { title: "B", link: ad("2") }], k),
        availabilityMessage([{ title: "A", link: ad(k) }], k, { introduce: true, lang: "RW" }),
        availabilityMessage([{ title: "A", link: ad(k) }], k, { introduce: true, lang: "FR" }),
        aboutMeMessage(demand, k),
        reAskMessage("Hi", k),
        reAskMessage("Hello how are you?", k),
        availableAckMessage(k),
        takenAckMessage(k),
        priceQuestionMessage(k),
        viewingChosenMessage("Flat", "Sat 18 Oct, 10:00", `https://x/b/${k}`),
      ]) expect(t, t).not.toMatch(emoji);
    }
  });

  it("picks the same phrasing for the same seed", () => {
    expect(pickPhrase("seed", ["a", "b", "c"])).toBe(pickPhrase("seed", ["a", "b", "c"]));
  });

  it.each(["Are you a bot?", "r u a robot", "is this automatic?", "Are you a real person?", "Uri umuntu?"])("%s goes to a person", (t) => {
    expect(parseBrokerReply(t).asksIfBot).toBe(true);
  });
  it.each(["How much?", "Is there a washing machine", "Yes available", "Price 300k"])("%s is not a bot question", (t) => {
    expect(parseBrokerReply(t).asksIfBot).toBe(false);
  });

  it("asks for the chosen viewing time as Mkan, for its tenant", () => {
    const text = viewingChosenMessage("Flat", "Sat 18 Oct, 10:00", "https://x/b/t");
    expect(text).toContain("Sat 18 Oct, 10:00");
    expect(text).toMatch(/Mkan/);
    expect(text).not.toContain("Flat");
    expect(text).not.toMatch(POSING);
  });
});

describe("tiktok mirror", () => {
  const home = {
    source: "TIKTOK",
    sourceId: "tiktok:123",
    pipelineStage: "VETTING",
    homeStatus: "SCRAPED",
    rentPeriod: "MONTH",
    priceMonthLocal: { amountMicros: 600_000_000_000, currencyCode: "RWF" },
    homeState: "KICUKIRO",
    homeAddress: { addressStreet1: "Kagarama" },
    titleEn: "3-bedroom house in Kagarama",
    bedrooms: 3,
    propertyType: "APARTMENT",
    sourceUrl: { primaryLinkUrl: "https://www.tiktok.com/@mossa/video/123", secondaryLinks: [] },
    photoUrls: { primaryLinkUrl: "https://cdn/1.jpg", secondaryLinks: [{ url: "https://cdn/2.jpg" }] },
  };
  const host = { tiktokHandle: "mossa", name: "Mossa", phone: { primaryPhoneNumber: "788000000", primaryPhoneCallingCode: "+250" }, agencySuspected: true };

  it("maps a monthly TikTok home to an unpublished lead with its broker", () => {
    const plan = planMirror(home, host);
    expect("skip" in plan).toBe(false);
    if ("skip" in plan) return;
    expect(plan.listing).toMatchObject({ priceMonth: 600_000, bedrooms: 3, propertyType: "Apartment", photoUrls: ["https://cdn/1.jpg", "https://cdn/2.jpg"] });
    expect(plan.location).toMatchObject({ address: "Kagarama", state: "Kicukiro", zoneKey: "KIGALI_KICUKIRO" });
    expect(plan.broker).toMatchObject({ handle: "mossa", role: "BROKER" });
    expect(plan.broker.phone).toMatch(/788000000/);
  });

  it("skips what the agent cannot use", () => {
    expect(planMirror({ ...home, rentPeriod: "NIGHT" }, host)).toEqual({ skip: "not a monthly rent" });
    expect(planMirror(home, { ...host, phone: null })).toEqual({ skip: "no broker phone" });
    expect(planMirror({ ...home, pipelineStage: "DUPLICATE" }, host)).toEqual({ skip: "stage DUPLICATE" });
    // A duplicate still at VETTING is skipped for its status, and says so (it read "stage VETTING").
    expect(planMirror({ ...home, pipelineStage: "VETTING", homeStatus: "DUPLICATE" }, host)).toEqual({ skip: "status DUPLICATE" });
  });
});

describe("who to ask", () => {
  // Each broker their own number: one number under two accounts is one person (pickBroker asks it once).
  const b = (userId: string) => ({ listingId: 5, userId, user: { phoneNumber: `+25078800000${userId.charCodeAt(0) % 10}`, username: null, sourceHostId: `tiktok:${userId}` } });
  const now = Date.parse("2026-11-01T12:00:00Z");
  const hours = (h: number) => new Date(now + h * 3_600_000);
  const req = (brokerUserId: string, status: string, createdAt = hours(-30), expiresAt = hours(-6)) => ({ id: `r-${brokerUserId}`, listingId: 5, brokerUserId, status, expiresAt, taskId: "t0", createdAt });

  it("joins a question still out, else asks the first broker not asked about the home lately", async () => {
    const { pickBroker } = await import("../../src/components/agent/broker");
    expect(pickBroker([b("a"), b("b")], new Map(), now)).toEqual({ ask: b("a") });
    expect(pickBroker([b("a"), b("b")], new Map([["5:a", req("a", "NO_REPLY")]]), now)).toEqual({ ask: b("b") });
    expect(pickBroker([b("a"), b("b")], new Map([["5:b", req("b", "PENDING", hours(-2), hours(22))]]), now)).toMatchObject({ join: { brokerUserId: "b" } });
  });

  // Listing 7106 (2026-12-01): one ask that was never sent (the outbox dropped it as stale and pulled its expiry
  // forward) and eight `joined` rows that kept the old expiry. The newest row was a join, so every later tenant
  // joined an ask nobody would answer, and none of them was told.
  it("a joined row never keeps a dead ask open: later tenants do not join it", async () => {
    const { pickBroker, newestPerBroker } = await import("../../src/components/agent/broker");
    const root = { ...req("a", "PENDING", hours(-6), hours(-0.5)), id: "root", channel: "queued" };
    const joined = [1, 2, 3].map((n) => ({ ...req("a", "PENDING", hours(-6 + n), hours(18)), id: `j${n}`, taskId: `t${n}`, channel: "joined" }));
    const recent = newestPerBroker([root, ...joined]);
    expect(recent.get("5:a")!.id).toBe("root");
    // Before: the newest row was joined[2] (pending, 18 h left), so pickBroker returned { join }.
    expect(pickBroker([b("a")], recent, now)).toBeNull();
    // While the real ask is live, a later tenant still joins it (nothing is sent again).
    const live = newestPerBroker([{ ...root, expiresAt: hours(18) }, ...joined]);
    expect(pickBroker([b("a")], live, now)).toMatchObject({ join: { id: "root" } });
  });

  it("never asks the same broker about the same home again the next day (the 10-24..11-01 loop)", async () => {
    const { pickBroker } = await import("../../src/components/agent/broker");
    // One broker, asked 30 h ago, silent: the hourly cron used to ask them again every day for a week.
    expect(pickBroker([b("a")], new Map([["5:a", req("a", "NO_REPLY")]]), now)).toBeNull();
    // A pending ask past its expiry is neither joined nor repeated.
    expect(pickBroker([b("a")], new Map([["5:a", req("a", "PENDING")]]), now)).toBeNull();
    // A broker who said "rented" is not asked again either.
    expect(pickBroker([b("a")], new Map([["5:a", req("a", "RENTED")]]), now)).toBeNull();
  });

  it("hands a slow ask on to the next broker, never back to the one still being asked", async () => {
    const { pickBroker } = await import("../../src/components/agent/broker");
    const pending = new Map([["5:a", req("a", "PENDING", hours(-4), hours(20))]]);
    expect(pickBroker([b("a"), b("b")], pending, now, { join: false })).toEqual({ ask: b("b") });
    expect(pickBroker([b("a")], pending, now, { join: false })).toBeNull();
  });

  it("asks again a broker who said it was available, once that answer is old", async () => {
    const { pickBroker } = await import("../../src/components/agent/broker");
    expect(pickBroker([b("a")], new Map([["5:a", req("a", "AVAILABLE", hours(-24))]]), now)).toBeNull();
    expect(pickBroker([b("a")], new Map([["5:a", req("a", "AVAILABLE", hours(-24 * 4))]]), now)).toEqual({ ask: b("a") });
  });

  // 2026-11-12: a real tenant picked a home whose only broker had been asked daily in late October and never
  // answered. Nobody was asked, and the tenant was promised a person who never wrote.
  it("a tenant's own pick re-asks a broker who was silent on the home, once the last ask is three days old", async () => {
    const { pickBroker } = await import("../../src/components/agent/broker");
    const silent = (h: number) => new Map([["5:a", req("a", "NO_REPLY", hours(h))]]);
    // Not a pick (the hourly cron, a search): the gap holds, as before.
    expect(pickBroker([b("a")], silent(-24 * 12), now)).toBeNull();
    expect(pickBroker([b("a")], silent(-24 * 12), now, { tenantPick: true })).toEqual({ ask: b("a"), override: true });
    // Asked two days ago: too soon, even for a pick.
    expect(pickBroker([b("a")], silent(-24 * 2), now, { tenantPick: true })).toBeNull();
    // A broker never asked about it still goes first, with no override.
    expect(pickBroker([b("a"), b("b")], silent(-24 * 12), now, { tenantPick: true })).toEqual({ ask: b("b") });
  });

  it("a pick never re-asks a broker who said rented, one still being asked past expiry, or one already re-asked this week", async () => {
    const { pickBroker } = await import("../../src/components/agent/broker");
    expect(pickBroker([b("a")], new Map([["5:a", req("a", "RENTED", hours(-24 * 12))]]), now, { tenantPick: true })).toBeNull();
    expect(pickBroker([b("a")], new Map([["5:a", req("a", "PENDING", hours(-24 * 12))]]), now, { tenantPick: true })).toBeNull();
    const silent = new Map([["5:a", req("a", "NO_REPLY", hours(-24 * 12))]]);
    expect(pickBroker([b("a")], silent, now, { tenantPick: true, overridden: new Set(["a"]) })).toBeNull();
  });

  // 2026-12-09: a tenant picked K5817, whose only ask had expired in the outbox unsent, and heard "no broker".
  it("a tenant's pick asks again when the earlier ask never reached the broker", async () => {
    const { pickBroker, newestPerBroker, reachedBroker } = await import("../../src/components/agent/broker");
    const row = (status: string, channel: string, h: number) => ({ ...req("a", status, hours(h)), id: `${channel}${h}`, channel });
    const unsent = [row("NO_REPLY", "queued", -24), row("NO_REPLY", "joined", -12)];
    expect(pickBroker([b("a")], newestPerBroker(unsent), now, { tenantPick: true })).toBeNull();
    expect(pickBroker([b("a")], newestPerBroker(unsent.filter(reachedBroker)), now, { tenantPick: true })).toEqual({ ask: b("a") });
    // One that did go out still counts as silence, and one still waiting to go is still joined.
    expect([row("NO_REPLY", "evolution", -24), row("PENDING", "queued", -1), row("RENTED", "joined", -24)].every(reachedBroker)).toBe(true);
  });
});

describe("one house, several brokers", () => {
  it("groups TikTok leads across brokers, never site homes", async () => {
    const { groupDuplicates } = await import("../../src/components/agent/rank");
    const lead = (id: number, hostId: string, address: string) =>
      ({ id, hostId, rentPeriod: "MONTHLY", priceMonth: 500_000, bedrooms: 2, guestCount: 4, district: "Kicukiro", averageRating: null, numberOfReviews: null, confirmedAt: null, approxLocation: true, address }) as never;
    expect(groupDuplicates([lead(1, "a", "Kabeza"), lead(2, "b", "Kabeza / Samuduha")]).removed).toBe(1);
    const site = (id: number, hostId: string) => ({ ...(lead(id, hostId, "") as object), approxLocation: false, address: "KN 5 Rd" }) as never;
    expect(groupDuplicates([site(3, "a"), site(4, "b")]).removed).toBe(0);
  });

  it("keeps the ad a tenant's ref named, and keeps it on the shortlist when it fits", async () => {
    const { groupDuplicates, rankCandidates } = await import("../../src/components/agent/rank");
    const { EMPTY_REQUIREMENTS: E } = await import("../../src/components/agent/requirements");
    const lead = (id: number, price: number, address: string) =>
      ({ id, hostId: `h${id}`, rentPeriod: "MONTHLY", priceMonth: price, bedrooms: 2, guestCount: 4, district: "Kicukiro", averageRating: null, numberOfReviews: null, confirmedAt: null, approxLocation: true, address, amenities: [], highlights: [] }) as never;
    // Two brokers posted the same house: the one the tenant's ref named stands for it.
    expect(groupDuplicates([lead(1, 500_000, "Kabeza"), lead(2, 500_000, "Kabeza")], 2).kept.map((c) => (c as { id: number }).id)).toEqual([2]);
    // Seven homes fit and one is left off the six: pinned, it leads them.
    const homes = [1, 2, 3, 4, 5, 6, 7].map((i) => lead(i, 200_000 + i * 20_000, `Place${i}`));
    const r = { ...E, stay: "long" as const, district: "KICUKIRO" as const, bedrooms: 2, maxPrice: 400_000, pricePeriod: "month" as const };
    const plain = rankCandidates(homes, r).ranked.map((x) => x.id);
    const last = [1, 2, 3, 4, 5, 6, 7].find((id) => !plain.includes(id))!;
    expect(plain).toHaveLength(6);
    const pinned = rankCandidates(homes, r, 6, new Date(), last).ranked.map((x) => x.id);
    expect(pinned[0]).toBe(last);
    expect(pinned).toHaveLength(6);
  });
});

describe("one person, two accounts", () => {
  it("is not asked again as 'the next broker' for the same home", async () => {
    const { pickBroker } = await import("@/components/agent/broker");
    const now = Date.parse("2026-11-06T10:00:00Z");
    const link = (userId: string, phone: string) => ({ listingId: 5, userId, user: { phoneNumber: phone, username: null, sourceHostId: null } });
    const silent = { id: "r1", listingId: 5, brokerUserId: "u1", status: "NO_REPLY", createdAt: new Date(now - 30 * 3_600_000), expiresAt: new Date(now - 6 * 3_600_000) };
    const brokers = [link("u1", "+250720000015"), link("u2", "250720000015"), link("u3", "+250720000016")];
    expect(pickBroker(brokers as never, new Map([["5:u1", silent as never]]), now)).toEqual({ ask: brokers[2] });
  });
});
