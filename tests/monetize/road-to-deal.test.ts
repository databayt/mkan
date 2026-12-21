/**
 * The road to the first deal (2026-11-30): the weakest step and its fix, the ladder to break-even, and how
 * people arrive.
 */
import { describe, expect, it } from "vitest";
import { arrivalMix, arrivalOf, buildRoadToDeal, dealLadder, isLoggedOutReason, reasonKey, weakestStep, windowStats, type WindowStats } from "@/lib/monetize/road-to-deal-pure";

const NOW = Date.parse("2026-11-30T12:00:00Z");
const ago = (days: number) => new Date(NOW - days * 86_400_000);

const w = (over: Partial<{ posted: number; loggedOut: boolean; asked: number; answered: number; available: number; viewings: number; paid: number; connected: number; talked: number }> = {}): WindowStats => {
  const o = { posted: 5, loggedOut: false, asked: 10, answered: 6, available: 3, viewings: 2, paid: 1, connected: 0, talked: 0, ...over };
  return {
    days: 7,
    tiktok: { posted: o.posted, failed: 0, reasons: [], loggedOut: o.loggedOut },
    brokers: { asked: o.asked, answered: o.answered, available: o.available, rented: o.answered - o.available, noReply: o.asked - o.answered, answeredRate: o.asked ? o.answered / o.asked : null, availableRate: o.asked ? o.available / o.asked : null },
    viewings: o.viewings,
    paid: o.paid,
    connected: o.connected,
    talked: o.talked,
  };
};

describe("failure reasons", () => {
  it("reads a lost TikTok session", () => {
    expect(isLoggedOutReason("Not logged in: the login page showed a QR code")).toBe(true);
    expect(isLoggedOutReason("Session expired")).toBe(true);
    expect(isLoggedOutReason("Upload button never appeared")).toBe(false);
    expect(isLoggedOutReason(null)).toBe(false);
  });
  it("groups the same reason, whatever the file", () => {
    expect(reasonKey("Upload button never appeared: K5811.mp4")).toBe("Upload button never appeared");
    expect(reasonKey("Upload button never appeared: K6001.mp4")).toBe("Upload button never appeared");
    expect(reasonKey("TikTok logged out, scan the QR")).toBe("logged out");
    expect(reasonKey("")).toBe("unknown");
  });
});

describe("windowStats", () => {
  const posts = [
    { status: "POSTED", reason: null, postedAt: ago(1), updatedAt: ago(1) },
    { status: "POSTED", reason: null, postedAt: ago(20), updatedAt: ago(20) },
    { status: "FAILED", reason: "Not logged in: QR", postedAt: null, updatedAt: ago(2) },
    { status: "FAILED", reason: "Upload button never appeared: a.mp4", postedAt: null, updatedAt: ago(10) },
    { status: "REJECTED", reason: "x", postedAt: null, updatedAt: ago(1) },
  ];
  const asks = [
    { status: "AVAILABLE", sentAt: ago(1), respondedAt: ago(1) },
    { status: "RENTED", sentAt: ago(2), respondedAt: ago(2) },
    // Closed by another broker's answer: no respondedAt, so not this broker's answer.
    { status: "AVAILABLE", sentAt: ago(3), respondedAt: null },
    { status: "NO_REPLY", sentAt: ago(15), respondedAt: null },
  ];
  const deals = [
    { status: "PAID", createdAt: ago(40), paidAt: ago(3) },
    { status: "VIEWED", createdAt: ago(2), paidAt: null },
  ];
  const s7 = windowStats({ posts, asks, viewingDates: [ago(1), ago(12)], deals }, NOW, 7);
  const s30 = windowStats({ posts, asks, viewingDates: [ago(1), ago(12)], deals }, NOW, 30);
  it("counts 7 days", () => {
    expect(s7.tiktok).toMatchObject({ posted: 1, failed: 1, loggedOut: true, reasons: [{ reason: "logged out", n: 1 }] });
    expect(s7.brokers).toMatchObject({ asked: 3, answered: 2, available: 1, rented: 1, noReply: 0 });
    expect(s7.brokers.answeredRate).toBeCloseTo(2 / 3);
    expect(s7.viewings).toBe(1);
    expect(s7.paid).toBe(1);
  });
  it("counts 30 days", () => {
    expect(s30.tiktok).toMatchObject({ posted: 2, failed: 2 });
    expect(s30.brokers).toMatchObject({ asked: 4, noReply: 1 });
    expect(s30.viewings).toBe(2);
  });
  it("has no rate with no asks", () => {
    expect(windowStats({ posts: [], asks: [], viewingDates: [], deals: [] }, NOW, 7).brokers.answeredRate).toBeNull();
  });
});

describe("weakestStep: the first broken step, and its one fix", () => {
  it("logged out: scan the QR", () => expect(weakestStep(w({ posted: 0, loggedOut: true }))).toEqual({ step: "tiktok", fix: "scanQr" }));
  it("nothing posted for another reason: post again", () => expect(weakestStep(w({ posted: 0 }))).toEqual({ step: "tiktok", fix: "postAgain" }));
  it("brokers silent: fan out the ask", () => expect(weakestStep(w({ asked: 20, answered: 3, available: 0 }))).toEqual({ step: "brokers", fix: "fanOut" }));
  it("brokers answer but none available: fresher homes", () => expect(weakestStep(w({ asked: 10, answered: 6, available: 0 }))).toEqual({ step: "brokers", fix: "fresherHomes" }));
  it("no viewings: book on the first yes", () => expect(weakestStep(w({ viewings: 0, paid: 0 }))).toEqual({ step: "viewings", fix: "bookOnYes" }));
  it("viewed, not paid: ask the commission", () => expect(weakestStep(w({ paid: 0 }), 2)).toEqual({ step: "paid", fix: "askCommission" }));
  it("a step above wins over one below it", () => expect(weakestStep(w({ posted: 0, loggedOut: true, viewings: 0, paid: 0 })).step).toBe("tiktok"));
  it("numbers exchanged: silent brokers stop nobody, whether they talked is the question", () => {
    expect(weakestStep(w({ asked: 20, answered: 0, available: 0, connected: 4, viewings: 0, paid: 0 }))).toEqual({ step: "viewings", fix: "askTalked" });
    expect(weakestStep(w({ connected: 4, talked: 2, paid: 1 }))).toEqual({ step: "paid", fix: "keepGoing" });
  });
  it("counts exchanges and talks inside the window only", () => {
    const s = windowStats({ posts: [], asks: [], viewingDates: [], deals: [], connects: [{ at: ago(1), talked: true }, { at: ago(3), talked: false }, { at: ago(20), talked: true }, { at: null, talked: true }] }, NOW, 7);
    expect([s.connected, s.talked]).toEqual([2, 1]);
  });
  it("nothing broken: keep going", () => expect(weakestStep(w())).toEqual({ step: "paid", fix: "keepGoing" }));
  it("today's numbers: 6 answers, none available, TikTok stopped → the TikTok fix", () => {
    expect(weakestStep(w({ posted: 0, loggedOut: true, asked: 20, answered: 6, available: 0, viewings: 0, paid: 0 })).fix).toBe("scanQr");
  });
});

describe("dealLadder", () => {
  const base = { fixedMonthlyRwf: 79_978, medianRentRwf: 350_000, leanRentRwf: 700_000, commissionPct: [0.25, 0.3] as const, sharePct: 0.1, paidTotal: 0 };
  it("shows the rent mix lever: dearer homes need fewer deals", () => {
    const l = dealLadder(base);
    expect(l.rungs.map((r) => [r.rentKind, r.rentRwf, r.shareRwf, r.dealsToBreakEven])).toEqual([
      ["median", 350_000, 9_600, 9],
      ["low", 300_000, 8_300, 10],
      ["lean", 700_000, 19_300, 5],
    ]);
    expect(l.rungs[2]!.profitAt10Rwf).toBe(10 * 19_300 - 79_978);
    expect(l.rungs[1]!.profitAt10Rwf).toBe(10 * 8_300 - 79_978);
    expect(l.firstDone).toBe(false);
    expect(l.tenLeft).toBe(10);
  });
  it("skips the median row when there are no live homes, and counts deals done", () => {
    const l = dealLadder({ ...base, medianRentRwf: null, paidTotal: 3 });
    expect(l.rungs.map((r) => r.rentKind)).toEqual(["low", "lean"]);
    expect(l).toMatchObject({ firstDone: true, tenLeft: 7, paidTotal: 3 });
  });
  it("each deal past break-even adds its share", () => {
    expect(dealLadder(base).rungs[2]!.profitPerExtraDealRwf).toBe(19_300);
  });
});

describe("arrivalOf", () => {
  const r = (firstText: string | null, refSource: string | null = null, refListingId: number | null = null) => ({ firstText, refSource, refListingId });
  it("a typed code", () => {
    expect(arrivalOf(r("Check K6823 for me"))).toBe("code");
    expect(arrivalOf(r("k 6823"))).toBe("code");
    expect(arrivalOf(r("hello k-5811 please"))).toBe("code");
  });
  it("a bare two-digit code, only on its own", () => {
    expect(arrivalOf(r("42"))).toBe("code");
    expect(arrivalOf(r(" 07 "))).toBe("code");
    expect(arrivalOf(r("I need 2 bedrooms, 42 sqm"))).toBe("text");
    expect(arrivalOf(r("350000"))).toBe("text");
  });
  it("media even when the reading names a code", () => {
    expect(arrivalOf(r("[photo: screenshot of a TikTok ad, K6823, 120k a month]"))).toBe("media");
    expect(arrivalOf(r('[voice note, rw: "muraho"]'))).toBe("media");
  });
  it("a TikTok link", () => {
    expect(arrivalOf(r("You posted this https://vm.tiktok.com/ZMabc123/"))).toBe("tiktok");
  });
  it("a chat opened from a TikTok code button came with a code", () => {
    expect(arrivalOf(r("hello", "tiktok", 6823))).toBe("code");
    expect(arrivalOf(r("hello", "k_page"))).toBe("code");
    expect(arrivalOf(r("hello", "organic"))).toBe("text");
  });
  it("free text and empty", () => {
    expect(arrivalOf(r("I want a 2 bedroom in Kimironko"))).toBe("text");
    expect(arrivalOf(r(null))).toBe("text");
  });
});

describe("arrivalMix", () => {
  const rows = [
    { createdAt: ago(1), firstText: "K6823", refSource: null, refListingId: null },
    { createdAt: ago(2), firstText: "[photo: x]", refSource: null, refListingId: null },
    { createdAt: ago(3), firstText: "hello", refSource: null, refListingId: null },
    { createdAt: ago(4), firstText: "hi", refSource: null, refListingId: null },
    { createdAt: ago(40), firstText: "K1111", refSource: null, refListingId: null },
  ];
  it("counts the window and the share with a code", () => {
    const m = arrivalMix(rows, NOW, 30);
    expect(m).toMatchObject({ chats: 4, code: 1, media: 1, tiktok: 0, text: 2, codeShare: 0.25, callChats: 0 });
  });
  it("renders gracefully with no chats and carries the call count", () => {
    expect(arrivalMix([], NOW, 30)).toMatchObject({ chats: 0, codeShare: null });
    expect(arrivalMix(rows, NOW, 30, 4).callChats).toBe(4);
  });
});

describe("buildRoadToDeal", () => {
  it("ties the steps, the weakest and the ladder together", () => {
    const road = buildRoadToDeal({
      now: NOW,
      posts: [{ status: "FAILED", reason: "Not logged in", postedAt: null, updatedAt: ago(1) }],
      asks: [{ status: "AVAILABLE", sentAt: ago(1), respondedAt: ago(1) }],
      viewingDates: [],
      deals: [],
      openDeals: 0,
      arrivals: [],
      callChats: 0,
      paidTotal: 0,
      fixedMonthlyRwf: 79_978,
      medianRentRwf: 350_000,
      leanRentRwf: 700_000,
      commissionPct: [0.25, 0.3],
      sharePct: 0.1,
    });
    expect(road.tiktokLoggedOut).toBe(true);
    expect(road.weakest).toEqual({ step: "tiktok", fix: "scanQr" });
    expect(road.ladder.rungs).toHaveLength(3);
    expect(road.w30.brokers.asked).toBe(1);
  });
});
