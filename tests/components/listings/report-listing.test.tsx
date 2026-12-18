// @vitest-environment jsdom
// The report dialog used to throw the report away and say "We got your report".
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import React from "react";

const submitReport = vi.fn();
vi.mock("@/lib/report-client/actions", () => ({ submitReport: (...a: unknown[]) => submitReport(...a) }));
vi.mock("@/components/internationalization/use-locale", () => ({ useLocale: () => ({ locale: "en" }) }));
const dict = {
  rental: { listing: { reportListing: { link: "Report this listing", sending: "Sending…", failed: "We could not send your report. Please try again." } } },
};
vi.mock("@/components/internationalization/dictionary-context", () => ({ useDictionary: () => dict }));
vi.mock("@/components/internationalization/use-dictionary", () => ({ useDictionary: () => dict }));

import ReportListingLink, { reportDescription } from "@/components/listings/report-listing";
import { floorFor, meetsFloor } from "@/lib/report-client/payload";
import { REPORT_LIMITS } from "@/lib/report-client/schema";

async function toDetailStep(text: string) {
  render(<ReportListingLink code="1002-01" />);
  fireEvent.click(screen.getByRole("button", { name: "Report this listing" }));
  fireEvent.click(await screen.findByText("It’s a scam"));
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  fireEvent.change(await screen.findByRole("textbox"), { target: { value: text } });
}

describe("report this listing", () => {
  it("always clears the anonymous minimum, even for a one-word detail", () => {
    const d = reportDescription("1002-01", "It’s a scam", "bad");
    expect(d.length).toBeGreaterThanOrEqual(REPORT_LIMITS.anonymous.minChars);
    expect(meetsFloor(d, floorFor({}))).toBe(true);
    expect(d).toContain("1002-01");
  });

  it("shows the confirmation only after the service says ok, and sends category data", async () => {
    let resolve!: (v: unknown) => void;
    submitReport.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    await toDetailStep("The host asked me to pay outside");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    const sending = await screen.findByRole("button", { name: "Sending…" });
    expect(sending).toBeDisabled();
    expect(screen.queryByText("We got your report")).toBeNull();
    const arg = submitReport.mock.calls[0]![0] as { category: string; description: string; locale: string; pageUrl: string };
    expect(arg.category).toBe("data");
    expect(arg.locale).toBe("en");
    expect(arg.description).toContain("1002-01");
    expect(arg.description).toContain("It’s a scam");
    resolve({ ok: true, ref: "r1", status: "received" });
    expect(await screen.findByText("We got your report")).toBeInTheDocument();
  });

  it("shows the failed string and lets the person retry when the service says no", async () => {
    submitReport.mockResolvedValueOnce({ ok: false, error: "unavailable" });
    await toDetailStep("The host asked me to pay outside");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not send your report. Please try again.");
    expect(screen.queryByText("We got your report")).toBeNull();
    submitReport.mockResolvedValueOnce({ ok: true, ref: "r2", status: "received" });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(screen.getByText("We got your report")).toBeInTheDocument());
  });
});
