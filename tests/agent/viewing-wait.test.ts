/**
 * The wall after a broker's yes (2026-11-29): 7 tenants named a viewing time, 0 were booked. The real cases, numbers
 * masked: K6972 (a yes, then "tell me a day and time" a day later), …927 ("None How about 14;00" got an error with an
 * empty title), a reminder that linked another video than the ask, "the ad doesn't say" to a money question, and a
 * tenant at 50-70k who got seven "would you change…?" in 90 minutes. The database and the sends are stubbed.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const store = new Map<string, unknown>();
const sent: { kind: string; to: string; body: string; label: string }[] = [];
const SLOTS = [new Date("2026-11-30T07:00:00Z"), new Date("2026-12-01T07:00:00Z")]; // Mon 09:00, Tue 09:00 Kigali

vi.mock("@/lib/db", () => ({
  db: {
    waState: {
      findUnique: vi.fn(async ({ where }: { where: { key: string } }) => (store.has(where.key) ? { value: store.get(where.key) } : null)),
      upsert: vi.fn(async ({ where, create }: { where: { key: string }; create: { value: unknown } }) => void store.set(where.key, JSON.parse(JSON.stringify(create.value)))),
      update: vi.fn(async () => ({})),
    },
    brokerRequest: { findMany: vi.fn(), findFirst: vi.fn() },
    listingBroker: { findMany: vi.fn() },
    listing: { findUnique: vi.fn(async () => ({ title: "1-room rental in Gisozi" })) },
  },
}));
vi.mock("@/components/agent/whatsapp", () => ({ sendMessages: async (m: typeof sent) => void sent.push(...m), postSlackCard: async () => {} }));
vi.mock("@/components/agent/viewing-loop", () => ({ offerSlots: async () => SLOTS }));
vi.mock("@/components/agent/demand", () => ({ chatLink: () => "https://www.mkan.sd/en/find?c=t" }));
vi.mock("@/components/agent/deal-event", () => ({ dealEvent: async () => {} }));
vi.mock("@/components/agent/follow-homes", () => ({ newHomesFor: async () => [] }));

const { prepareDealSheet } = await import("@/components/agent/deal");
const { readViewingTime, moneyNorms, dealSlotsAskLine, viewingLabel } = await import("@/components/agent/deal-pure");
const { checkText } = await import("@/components/agent/whatsapp-format");
const { closestOverBudget, lowBudgetPlan, lowBudgetNote, guardDriverText, guardNumbers, DRIVER_SYSTEM } = await import("@/components/agent/driver-pure");
const { longStayCost } = await import("@/components/agent/cost");
const { askLinkFor } = await import("@/components/agent/home-path");
const { nudgeMessage } = await import("@/components/agent/broker-message");

const TENANT = "+250720000019";
const task = { id: "t1", locale: "en", shortlist: [{ id: 6972, title: "2-bed in Gikondo", cost: null }], messages: [], profile: { waPhone: TENANT } };
const kigali = (s: string) => new Date(`${s}:00+02:00`);

beforeEach(() => {
  store.clear();
  sent.length = 0;
});

describe("K6972: the broker's yes lands with two slots in the same minute", () => {
  it("the deal sheet ends on two concrete times, never 'tell me a day and time'", async () => {
    const sheet = await prepareDealSheet(task as never, 6972);
    expect(sheet!.body).toContain("Mon 30 Nov, 09:00");
    expect(sheet!.body).toContain("Tue 1 Dec, 09:00");
    expect(sheet!.body).toMatch(/Which suits you: Mon 30 Nov, 09:00 or Tue 1 Dec, 09:00\?/);
    expect(sheet!.body).not.toMatch(/day and time|When can you come/i);
  });

  it("names a home the tenant was never shown by its own title, not its number", async () => {
    const sheet = await prepareDealSheet(task as never, 7643);
    expect(sheet!.body).toContain("1-room rental in Gisozi");
    expect(sheet!.body).not.toContain('"#7643"');
  });

  it("a bare yes takes the first slot: the ask is stored with it on the table", async () => {
    await prepareDealSheet(task as never, 6972);
    const ask = store.get("viewing-ask:250720000019") as { offered: string; offeredBy: string; listingId: number };
    expect(ask).toMatchObject({ offered: SLOTS[0]!.toISOString(), offeredBy: "mkan", listingId: 6972 });
  });

  it("in Kinyarwanda and Arabic too", () => {
    const labels = SLOTS.map((d) => viewingLabel(d, "rw"));
    expect(dealSlotsAskLine("rw", labels, "Osman")).toMatch(/Ni uwuhe ukubereye/);
    expect(dealSlotsAskLine("ar", SLOTS.map((d) => viewingLabel(d, "ar")), "Osman")).toMatch(/أي موعد يناسبك/);
  });

  it("no free slot: the old question stays, never an empty line", async () => {
    expect(dealSlotsAskLine("en", [], "Osman")).toBe("");
  });
});

describe("…927: a counter-time is read, never an error", () => {
  const now = kigali("2026-11-26T10:00"); // Thursday
  it.each([
    ["None How about 14;00", "2026-11-26T14:00"],
    ["None, how about 14:00", "2026-11-26T14:00"],
    ["how about 14h30?", "2026-11-26T14:30"],
    ["afternoon", "2026-11-26T14:00"],
    ["kuwa gatanu saa cyenda", "2026-11-27T15:00"],
    ["ejo saa cyenda", "2026-11-27T15:00"],
  ])("%s", (text, at) => {
    const when = readViewingTime(text, now) as { at: Date } | null;
    expect(when && "at" in when).toBe(true);
    expect(when!.at.toISOString()).toBe(kigali(at).toISOString());
  });

  it("the failure fallback never names an empty title", () => {
    for (const lang of ["en", "ar", "rw"] as const) {
      const t = checkText(lang, "retry", "");
      expect(t, lang).not.toMatch(/""|«»|"\s*"/);
      expect(t.length).toBeGreaterThan(20);
    }
    expect(checkText("en", "retry", "2-bed in Gikondo")).toMatch(/slipped on my side|didn't catch that/);
  });
});

describe("the reminder carries the ask's own link", () => {
  it("the same /k link for the same listing, never a broker's TikTok video", () => {
    const ask = askLinkFor(6994);
    expect(ask).toBe("https://www.mkan.sd/en/k/K6994?s=broker");
    const reminder = nudgeMessage([askLinkFor(6994)], "RW", "Eric");
    expect(reminder).toContain(ask);
    expect(reminder).not.toMatch(/tiktok/);
  });
});

describe("money answers: the Kigali norm, stated as a norm", () => {
  const cost = longStayCost({ rentPeriod: "MONTHLY", pricePerNight: null, priceMonth: 200_000, monthlyDiscount: null, cleaningFee: null, terms: null })!;
  it("advance, deposit, commission and utilities come with the usual figures and 'the broker confirms'", () => {
    const m = moneyNorms(cost)!;
    expect(m.advance).toMatch(/3 months of rent up front \(usual in Kigali, the broker confirms\)/);
    expect(m.deposit).toMatch(/half a month deposit/);
    expect(m.commission).toMatch(/25–30% of one month's rent/);
    expect(m.water).toMatch(/broker confirms/);
    expect(m.say).toMatch(/Never answer 'the ad does not say'/);
  });

  it("a term the ad states is said as the ad's", () => {
    const stated = longStayCost({ rentPeriod: "MONTHLY", pricePerNight: null, priceMonth: 200_000, monthlyDiscount: null, cleaningFee: null, terms: { monthsInAdvance: 2, noCommission: true } })!;
    expect(moneyNorms(stated)!.advance).toMatch(/2 months of rent up front \(from the ad\)/);
  });

  it("the driver is told to answer money from that field", () => {
    expect(DRIVER_SYSTEM).toMatch(/answered from the money field.*never as "the ad does not say"/s);
  });

  it("the booking confirmation to the broker asks the missing terms", async () => {
    const { viewingBookedBrokerMessage } = await import("@/components/agent/viewing-loop-pure");
    const en = viewingBookedBrokerMessage({ en: "Fri 4 Dec, 09:00", rep: "Osman", askPlace: false });
    expect(en).toMatch(/months of rent up front, deposit, commission, water and electricity\?/);
  });
});

describe("a budget nothing fits: one honest message, then the closest, never two questions in a row", () => {
  const homes = [
    { id: 1, title: "2-bed Kicukiro", cost: { period: "month", headline: 95_000 } },
    { id: 2, title: "1-bed Gikondo", cost: { period: "month", headline: 80_000 } },
    { id: 3, title: "Villa", cost: { period: "month", headline: 400_000 } },
  ];
  it("the closest one or two above 70k, nearest first, with how far over", () => {
    const over = closestOverBudget(homes, 70_000);
    expect(over.map((o) => [o.item.id, o.by])).toEqual([[2, 10_000], [1, 25_000]]);
  });

  it("first time: ask one thing; right after: no question, the closest and that brokers were asked", () => {
    expect(lowBudgetPlan(false, 2)).toBe("ask-one");
    expect(lowBudgetPlan(true, 2)).toBe("offer-closest");
    expect(lowBudgetPlan(true, 0)).toBe("say-asked");
    const note = lowBudgetNote("offer-closest", true);
    expect(note).toMatch(/Do NOT ask what they would change/);
    expect(note).toMatch(/closest_over_budget/);
    expect(note).toMatch(/asked brokers for one/);
    expect(lowBudgetNote("offer-closest", false)).not.toMatch(/asked brokers/);
    expect(lowBudgetNote("ask-one", false)).toMatch(/ONE detail/);
  });

  it("the guard refuses a second 'would you change…?' and two questions in one", () => {
    const ctx = { allowed: guardNumbers("70k", "80k a month"), tenantText: "70k", anyConfirmed: false, budgetKnown: true, said: [], noChangeAsk: true };
    const again = guardDriverText("Still nothing at 70k. Would you change the area?", ctx);
    expect(again.ok).toBe(false);
    expect(guardDriverText("Nothing at 70k yet, the closest is 80k. Want to see it?", ctx).ok).toBe(true);
    const two = guardDriverText("Would you raise the budget? Or change the area?", { ...ctx, noChangeAsk: false });
    expect(two.ok).toBe(false);
    expect(guardDriverText("Nothing at 70k. Would you change the area?", { ...ctx, noChangeAsk: false }).ok).toBe(true);
  });
});
