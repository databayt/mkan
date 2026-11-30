import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import ar from "@/components/internationalization/ar.json";
import en from "@/components/internationalization/en.json";
import { RoadToDealSection } from "@/components/monetize/road-to-deal";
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

describe("RoadToDealSection", () => {
  it("shows the logged-out alert and the one fix, in English", () => {
    render(<RoadToDealSection road={road} labels={en.monetize} locale="en" />);
    expect(screen.getByRole("alert").textContent).toContain("scan the QR in the vault Chrome");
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
