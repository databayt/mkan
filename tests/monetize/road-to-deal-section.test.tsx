import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import ar from "@/components/internationalization/ar.json";
import en from "@/components/internationalization/en.json";
import { RoadToDealSection } from "@/components/monetize/road-to-deal";
import { buildLadder } from "@/lib/monetize/ladder-pure";
import { buildRoadToDeal } from "@/lib/monetize/road-to-deal-pure";

const NOW = Date.parse("2026-11-30T12:00:00Z");
const road = buildRoadToDeal({
  now: NOW,
  posts: [{ status: "FAILED", reason: "Not logged in: QR", postedAt: null, updatedAt: new Date(NOW - 86_400_000) }],
  asks: [],
  viewingDates: [],
  deals: [],
  openDeals: 0,
  arrivals: [{ createdAt: new Date(NOW - 86_400_000), firstText: "K6823", refSource: null, refListingId: null }],
  callChats: 0,
  paidTotal: 0,
  fixedMonthlyRwf: 79_978,
  medianRentRwf: 350_000,
  leanRentRwf: 700_000,
  commissionPct: [0.25, 0.3],
  sharePct: 0.1,
});

const ago = (h: number) => new Date(NOW - h * 3_600_000);
const funnel = buildLadder({
  now: NOW,
  tasks: Array.from({ length: 12 }, (_, i) => ({ taskId: `t${i}`, personKey: `t${i}`, firstAt: ago(48), lastAt: ago(24) })),
  calls: [],
  requests: Array.from({ length: 8 }, (_, i) => ({ taskId: `t${i}`, listingId: i + 1, consentAt: ago(40), status: i < 6 ? "AVAILABLE" : "PENDING", respondedAt: i < 6 ? ago(36) : null })),
  slots: Array.from({ length: 4 }, (_, i) => ({ taskId: `t${i}`, payload: { at: "x", listingId: i + 1 }, createdAt: ago(30) })),
  visits: [],
  deals: [],
  typicalRentRwf: 600_000,
  commissionPct: [0.25, 0.3],
  sharePct: 0.1,
});

describe("RoadToDealSection", () => {
  it("renders the one-unit ladder, its math line, the lever and the free-viewings bar", () => {
    render(<RoadToDealSection road={{ ...road, funnel }} labels={en.monetize} locale="en" />);
    expect(screen.getByText(en.monetize.roadToDeal.funnel.title)).toBeTruthy();
    expect(screen.getByText("Broker said free")).toBeTruthy();
    expect(screen.getByText(en.monetize.roadToDeal.funnel.act.booked)).toBeTruthy();
    expect(screen.getByText("Free until 20 viewings")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("0");
    expect(screen.getByText(/12 people a week/)).toBeTruthy();
  });
  it("renders the ladder in Arabic", () => {
    render(<RoadToDealSection road={{ ...road, funnel }} labels={ar.monetize as never} locale="ar" />);
    expect(screen.getByText(ar.monetize.roadToDeal.funnel.title)).toBeTruthy();
    expect(screen.getByText(ar.monetize.roadToDeal.funnel.act.booked)).toBeTruthy();
  });
  it("shows the logged-out alert and the one fix, in English", () => {
    render(<RoadToDealSection road={road} labels={en.monetize} locale="en" />);
    expect(screen.getByRole("alert").textContent).toContain("pnpm tt:login");
    expect(screen.getByText(en.monetize.roadToDeal.fix.scanQr, { exact: false })).toBeTruthy();
    expect(screen.getByText(en.monetize.roadToDeal.ladder.title)).toBeTruthy();
    expect(screen.getByText(en.monetize.roadToDeal.arrival.callsSoon)).toBeTruthy();
  });
  it("renders in Arabic with the same keys", () => {
    render(<RoadToDealSection road={road} labels={ar.monetize as never} locale="ar" />);
    expect(screen.getByText(ar.monetize.roadToDeal.title)).toBeTruthy();
    expect(screen.getByText(ar.monetize.roadToDeal.fix.scanQr, { exact: false })).toBeTruthy();
  });
  it("has the same dictionary keys in both languages", () => {
    const keys = (o: unknown, p = ""): string[] => (o && typeof o === "object" ? Object.entries(o).flatMap(([k, v]) => keys(v, p + "." + k)) : [p]);
    expect(keys(ar.monetize.roadToDeal).sort()).toEqual(keys(en.monetize.roadToDeal).sort());
  });
});
