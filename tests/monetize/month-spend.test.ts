/** The month's TikTok spend at the turn of the Kigali month (databayt/mkan#202). */
import { describe, expect, it } from "vitest";
import { money, monthSpendUsd } from "@/lib/monetize/money";

describe("monthSpendUsd", () => {
  it("drops the old month's total once the Kigali month has turned", () => {
    // 31 Dec 23:00 UTC is 1 Jan 01:00 in Kigali: the snapshot still sums December.
    expect(monthSpendUsd(2.46, new Date("2026-12-31T23:00:00Z"), "2027-01")).toBe(0);
  });
  it("keeps this month's total", () => {
    expect(monthSpendUsd(2.46, new Date("2027-01-01T00:05:00Z"), "2027-01")).toBe(2.46);
    expect(monthSpendUsd(undefined, new Date("2027-01-01T00:05:00Z"), "2027-01")).toBe(0);
    expect(monthSpendUsd(2.46, undefined, "2027-01")).toBe(0);
  });
  it("so break-even on day one is the fixed bills, not the old month times 31", () => {
    const usd = monthSpendUsd(2.46, new Date("2026-12-31T23:00:00Z"), "2027-01");
    const m = money({ received: {}, dealEarnedRwf: 0, apiUsd: 0, tiktokUsd: usd, fixedRwf: 79_978, chats: 0, leads: 0, paidDeals: 0, monthElapsed: 0 });
    expect(m.breakEvenRwf).toBe(79_978);
  });
});
