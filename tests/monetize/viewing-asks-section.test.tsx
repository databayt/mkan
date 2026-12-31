import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import en from "@/components/internationalization/en.json";
import { DealsSection } from "@/components/monetize/deals-section";
import type { MonetizeLabels } from "@/components/monetize/format";

vi.mock("@/lib/actions/monetize-actions", () => ({ markDealPaid: vi.fn(), sendMomoShareRequest: vi.fn(), sendShareRequest: vi.fn() }));

describe("the viewing asks block", () => {
  it("shows each ask once with its next step, wait, home and time, and says what was left out", () => {
    const html = renderToStaticMarkup(
      <DealsSection
        deals={[]}
        labels={en.monetize as unknown as MonetizeLabels}
        locale="en"
        payoutSet
        asks={{
          open: [{ key: "p:7106", listingId: 7106, taskId: "cmaaaaaaaaaaaaaaaaabc123", next: "newTime", time: "2026-12-02T08:00:00Z", timeBy: "tenant", passed: true, since: "2026-12-01T08:00:00Z", days: 3, phone: "+250700000012", merged: 2, chats: 2, followUp: "Which day suits you now?" }],
          notReal: [{ why: "gone", asks: 8, homes: ["K6619 ×4"] }],
        }}
      />,
    );
    for (const text of ["K7106", "Time passed: ask the tenant for a new one", "3 days", "Asked for", "10:00", "2 asks in 2 chats, shown once", "https://wa.me/250700000012?text=Which%20day", "K6619 ×4"]) expect(html).toContain(text);
  });

  it("gives a TikTok tenant's pseudo number no WhatsApp link and says where to send", () => {
    const html = renderToStaticMarkup(
      <DealsSection
        deals={[]}
        labels={en.monetize as unknown as MonetizeLabels}
        locale="en"
        payoutSet
        asks={{
          open: [{ key: "p:7504", listingId: 7504, taskId: "cmaaaaaaaaaaaaaaaaabc123", next: "pickTime", stop: "tenantSilent", time: null, timeBy: null, passed: false, since: "2026-12-01T08:00:00Z", days: 3, phone: "+999000000000012", merged: 1, chats: 1, followUp: "Which day suits you now?" }],
          notReal: [],
        }}
      />,
    );
    expect(html).not.toContain("wa.me/999");
    expect(html).not.toContain("+999000000000012");
    for (const text of ["Which day suits you now?", "send this in the TikTok chat"]) expect(html).toContain(text);
  });
});
