import { describe, expect, it } from "vitest";
import {
  BAIT_WINDOW_HOURS, PULL_AT, UNVERIFIED_AT, baitByBroker, dHashFromGrey, engagementBaseline, engagementZ, findDuplicates, fitLogistic, hamming,
  mad, median, payFirstHits, placeholderPrices, precisionRecall, predictLogistic, priceTier, riskAction, robustZ, scoreRisk, signalVector,
  type AvailabilityEvent, type EngagementBaseline,
} from "@/lib/pricing/risk-pure";

const baseline: EngagementBaseline = { n: 40, medLogViews: Math.log(300), madLogViews: 0.5, medLikeRate: 0.015, madLikeRate: 0.01 };
const codes = (r: ReturnType<typeof scoreRisk>) => r.reasons.map((x) => x.code);

describe("robust statistics", () => {
  it("median and MAD", () => {
    expect(median([1, 2, 3, 4, 100])).toBe(3);
    expect(mad([1, 2, 3, 4, 100])).toBe(1);
  });
  it("robustZ = 0.6745 (x - med) / MAD, MAD floored", () => {
    expect(robustZ(5, 3, 1)).toBeCloseTo(1.349, 3);
    expect(robustZ(5, 3, 0)).toBeCloseTo((0.6745 * 2) / 0.1, 6);
  });
  it("baseline needs 5 posts with views", () => {
    expect(engagementBaseline([{ views: 100, likes: 3 }])).toBeNull();
    const b = engagementBaseline(Array.from({ length: 6 }, (_, i) => ({ views: 100 + i * 10, likes: 3 })));
    expect(b?.n).toBe(6);
  });
});

describe("price signal", () => {
  it("tiers: -1 -> 8, -2 -> 25, -3 -> 45, -4 -> 55", () => {
    expect([-0.5, -1, -2.4, -3, -4.9].map(priceTier)).toEqual([0, 8, 25, 45, 55]);
  });
  it("price alone never reaches the pull line", () => {
    const r = scoreRisk({ price: 100_000, priceZ: -4.9 });
    expect(r.score).toBe(55);
    expect(r.action).toBe("unverified");
  });
  it("a fair price carries no signal", () => {
    expect(scoreRisk({ price: 300_000, priceZ: 0.2 }).score).toBe(0);
  });
});

describe("placeholder prices", () => {
  const ads = [...Array(10).fill(20_000), ...Array(3).fill(25_000), ...Array(200).fill(300_000), 70_000, 80_000, 90_000, 20_001];
  it("a round price many ads share is a placeholder; a rare or dear one is not", () => {
    const set = placeholderPrices(ads);
    expect(set.has(20_000)).toBe(true);
    expect(set.has(25_000)).toBe(false); // only 3 ads
    expect(set.has(300_000)).toBe(false); // above the ceiling
  });
  it("scores 20 once: a placeholder is not the home's price, so it is never also 'too cheap'", () => {
    expect(scoreRisk({ price: 20_000, priceZ: null, placeholder: true }).score).toBe(20);
    expect(scoreRisk({ price: 20_000, priceZ: -4.3, placeholder: true }).score).toBe(20);
  });
});

describe("engagement anomaly", () => {
  const hot = { views: 6_000, likes: 150, baseline };
  it("z of log views and like rate against its own baseline", () => {
    const z = engagementZ(hot)!;
    expect(z.zViews).toBeGreaterThan(4);
    expect(z.zRate).toBeLessThan(2); // 2.5% likes is an ordinary rate: only the views are the anomaly
    expect(engagementZ({ views: 1000, likes: 200, baseline })!.zRate).toBeGreaterThan(4);
  });
  it("counts ONLY beside a low price", () => {
    expect(codes(scoreRisk({ price: 70_000, priceZ: 0.3, engagement: hot }))).not.toContain("engagement");
    expect(codes(scoreRisk({ price: 70_000, priceZ: -2.5, engagement: hot }))).toContain("engagement");
  });
  it("half weight when the price is only mildly low", () => {
    const full = scoreRisk({ price: 70_000, priceZ: -2.5, engagement: hot }).reasons.find((r) => r.code === "engagement")!.points;
    const mild = scoreRisk({ price: 70_000, priceZ: -1.2, engagement: hot }).reasons.find((r) => r.code === "engagement")!.points;
    expect(full).toBeGreaterThanOrEqual(18);
    expect(Math.abs(mild - full / 2)).toBeLessThanOrEqual(1);
  });
  it("an ordinary post does not fire", () => {
    expect(codes(scoreRisk({ price: 70_000, priceZ: -2.5, engagement: { views: 320, likes: 5, baseline } }))).not.toContain("engagement");
  });
});

describe("duplicate media (dHash)", () => {
  it("dHash is 16 hex chars and hamming counts bits", () => {
    const px = Array.from({ length: 72 }, (_, i) => (i % 9) * 10); // brightness rises left to right: all bits 0
    expect(dHashFromGrey(px)).toBe("0000000000000000");
    const dec = Array.from({ length: 72 }, (_, i) => 90 - (i % 9) * 10); // falls: all bits 1
    expect(dHashFromGrey(dec)).toBe("ffffffffffffffff");
    expect(hamming("0000000000000000", "ffffffffffffffff")).toBe(64);
    expect(hamming("00000000000000ff", "0000000000000000")).toBe(8);
  });
  const home = (id: number, hash: string, broker: string, price: number, area: string) => ({ id, hash, broker, price, area });
  it("same photo under a different broker is flagged; one broker re-posting is not", () => {
    const d = findDuplicates([
      home(1, "00000000000000ff", "A", 100_000, "kimironko"),
      home(2, "00000000000000fe", "B", 90_000, "gikondo"), // 1 bit away, other broker
      home(3, "00000000000000ff", "A", 100_000, "kimironko"), // A again
      home(4, "ffffffffffffffff", "C", 50_000, "remera"),
    ]);
    expect(d.get(1)?.map((x) => x.id)).toEqual([2]);
    expect(d.get(2)?.map((x) => x.id).sort()).toEqual([1, 3]);
    expect(d.has(4)).toBe(false);
  });
  it("seven bits apart is not the same photo", () => {
    const d = findDuplicates([home(1, "000000000000007f", "A", 1, "x"), home(2, "0000000000000000", "B", 2, "y")]);
    expect(d.size).toBe(0);
  });
  it("scores 35, 45 with three or more other homes", () => {
    expect(scoreRisk({ price: 1, priceZ: null, dupOtherBrokers: 1 }).score).toBe(35);
    expect(scoreRisk({ price: 1, priceZ: null, dupOtherBrokers: 3 }).score).toBe(45);
  });
  it("cheap + stolen photo reaches the pull line", () => {
    expect(scoreRisk({ price: 1, priceZ: -3.2, dupOtherBrokers: 1 }).action).toBe("pull");
  });
});

describe("contact pattern", () => {
  it("one phone behind 3+ handles: 20; 2 handles: 8; a handle under a week old: +10", () => {
    expect(scoreRisk({ price: 1, priceZ: null, phoneHandles: 3 }).score).toBe(20);
    expect(scoreRisk({ price: 1, priceZ: null, phoneHandles: 2 }).score).toBe(8);
    expect(scoreRisk({ price: 1, priceZ: null, phoneHandles: 1 }).score).toBe(0);
    expect(scoreRisk({ price: 1, priceZ: null, handleAgeDays: 3 }).score).toBe(10);
    expect(scoreRisk({ price: 1, priceZ: null, handleAgeDays: 24 }).score).toBe(0);
  });
});

describe("pay-before-viewing words", () => {
  it.each([
    "Send money to reserve this house",
    "Please send the money first on MoMo",
    "Pay first then we show you the house",
    "MoMo first, then visit",
    "Reserve with 50,000 today",
    "deposit before viewing is required",
    "Ohereza amafaranga mbere yo kureba inzu",
    "Ishyura mbere",
    "Payez d'abord, visite après",
    "Verser un acompte avant la visite",
    "Tuma pesa kwanza",
    "Lipa kwanza ndipo uone nyumba",
  ])("flags %s", (t) => {
    expect(payFirstHits(t).length).toBeGreaterThan(0);
  });
  it.each([
    "2 months deposit and 1 month advance, viewing free",
    "Pay rent monthly, deposit refundable",
    "Nziza inzu, ahantu hari umutekano",
    "Tuma ujumbe kwa WhatsApp kuona nyumba",
  ])("does not flag %s", (t) => {
    expect(payFirstHits(t)).toEqual([]);
  });
  it("scores 50 and, with a low price, pulls", () => {
    expect(scoreRisk({ price: 1, priceZ: null, title: "House, send money to reserve" }).score).toBe(50);
    expect(scoreRisk({ price: 1, priceZ: -2.2, description: "Pay first" }).action).toBe("pull");
  });
});

describe("bait and switch", () => {
  const H = 3_600_000;
  const ev = (listingId: number, answer: "yes" | "taken", hours: number, offeredOther = false): AvailabilityEvent => ({ listingId, answer, at: hours * H, offeredOther });
  const homes = new Map([[1, "B"], [2, "B"], [3, "B"], [4, "B"], [5, "G"], [6, "G"], [7, "G"]]);
  it("counts a yes followed by taken inside the window, per broker", () => {
    const s = baitByBroker([
      ev(1, "yes", 0), ev(1, "taken", 72),
      ev(2, "yes", 0), ev(2, "taken", BAIT_WINDOW_HOURS), // exactly 96 h: inside
      ev(3, "yes", 0), ev(3, "taken", 200), // too late: honest, it was rented later
      ev(4, "yes", 0),
      ev(5, "yes", 0), ev(6, "yes", 0), ev(7, "yes", 0),
    ], homes);
    expect(s.get("B")).toEqual({ yeses: 4, flipped: 2, takens: 3, takenWithOther: 0 });
    expect(s.get("G")).toEqual({ yeses: 3, flipped: 0, takens: 0, takenWithOther: 0 });
  });
  it("a taken before the yes is not a flip", () => {
    const s = baitByBroker([ev(1, "taken", 0), ev(1, "yes", 10)], homes);
    expect(s.get("B")?.flipped).toBe(0);
  });
  it("needs 3 yeses; 2 of 4 = 0.5 scores 30, 1 of 3 = 0.33 scores nothing", () => {
    expect(scoreRisk({ price: 1, priceZ: null, bait: { yeses: 2, flipped: 2, takens: 2, takenWithOther: 0 } }).score).toBe(0);
    expect(scoreRisk({ price: 1, priceZ: null, bait: { yeses: 4, flipped: 2, takens: 2, takenWithOther: 0 } }).score).toBe(30);
    expect(scoreRisk({ price: 1, priceZ: null, bait: { yeses: 3, flipped: 1, takens: 1, takenWithOther: 0 } }).score).toBe(0);
    expect(scoreRisk({ price: 1, priceZ: null, bait: { yeses: 5, flipped: 2, takens: 2, takenWithOther: 0 } }).score).toBe(15);
  });
  it("'taken, but I have another' as a habit adds 10", () => {
    expect(scoreRisk({ price: 1, priceZ: null, bait: { yeses: 0, flipped: 0, takens: 4, takenWithOther: 3 } }).score).toBe(10);
  });
});

describe("K6972 (the case that started this)", () => {
  // 70,000 a month, Gikondo room stored as Villa: z -1.14 = fair. 6,291 views / 145 likes against a page median near 300 views.
  const k = {
    title: "1-room house with bathroom in Gikondo", price: 70_000, priceZ: -1.14,
    engagement: { views: 6_291, likes: 145, baseline },
  };
  it("scores low-medium on price + engagement alone, below the unverified line", () => {
    const r = scoreRisk(k);
    expect(codes(r)).toContain("price");
    expect(r.score).toBeGreaterThanOrEqual(10);
    expect(r.score).toBeLessThan(UNVERIFIED_AT);
  });
  it("with the broker's yes -> taken pattern met (3 yeses, 2 flipped), it lands in the unverified band, never pulled", () => {
    const r = scoreRisk({ ...k, bait: { yeses: 3, flipped: 2, takens: 2, takenWithOther: 0 } });
    expect(codes(r)).toContain("bait_switch");
    expect(r.score).toBeGreaterThanOrEqual(UNVERIFIED_AT);
    expect(r.score).toBeLessThan(PULL_AT);
  });
});

describe("score and action", () => {
  it("caps at 100 and sorts reasons by points", () => {
    const r = scoreRisk({ price: 1, priceZ: -5, placeholder: true, dupOtherBrokers: 4, phoneHandles: 5, handleAgeDays: 1, title: "send money", bait: { yeses: 6, flipped: 6, takens: 6, takenWithOther: 6 } });
    expect(r.score).toBe(100);
    expect(r.reasons[0].points).toBeGreaterThanOrEqual(r.reasons[1].points);
  });
  it("thresholds", () => {
    expect([0, 39, 40, 69, 70, 100].map(riskAction)).toEqual(["ok", "ok", "unverified", "unverified", "pull", "pull"]);
  });
});

describe("labels -> logistic regression", () => {
  it("learns that a fired signal predicts a scam, and precision/recall are computed", () => {
    // signal 0 fires on scams only; signal 1 is noise
    const X: number[][] = [], y: number[] = [];
    for (let i = 0; i < 40; i++) { const scam = i % 4 === 0; X.push([scam ? 1 : 0, i % 2, 0, 0, 0, 0, 0, 0, 0]); y.push(scam ? 1 : 0); }
    const w = fitLogistic(X, y);
    expect(w[1]).toBeGreaterThan(1);
    expect(Math.abs(w[2])).toBeLessThan(w[1]);
    const pred = X.map((x) => predictLogistic(w, x) >= 0.5);
    const pr = precisionRecall(pred, y.map(Boolean));
    expect(pr.precision).toBe(1);
    expect(pr.recall).toBe(1);
  });
  it("precision and recall by hand", () => {
    expect(precisionRecall([true, true, false, false], [true, false, true, false])).toEqual({ precision: 0.5, recall: 0.5, tp: 1, fp: 1, fn: 1 });
    expect(precisionRecall([false], [false]).precision).toBeNull();
  });
  it("signalVector marks fired signals in a fixed order", () => {
    const v = signalVector(scoreRisk({ price: 1, priceZ: -2.5, title: "pay first" }).reasons);
    expect(v).toEqual([1, 0, 0, 0, 0, 0, 1, 0, 0]);
  });
});

describe("duplicate media across one agency's handles", () => {
  const h = (id: number, broker: string, phones: string[]) => ({ id, hash: "ffffffffffffffff", broker, price: 500_000 + id, area: `a${id}`, phones });
  it("the same photo under two handles that share a phone is not a copy", () => {
    expect(findDuplicates([h(1, "x", ["+250788000001"]), h(2, "y", ["+250788000001"])]).size).toBe(0);
  });
  it("the same photo under two brokers with different phones is", () => {
    expect(findDuplicates([h(1, "x", ["+250788000001"]), h(2, "y", ["+250788000002"])]).get(1)?.length).toBe(1);
  });
});

describe("duplicate media: re-listing vs copy", () => {
  const h = (id: number, broker: string, price: number, area: string) => ({ id, hash: "ffffffffffffffff", broker, price, area });
  it("the same flat with two agents in the same area at a close price is a re-listing", () => {
    expect(findDuplicates([h(1, "x", 800_000, "Remera"), h(2, "y", 850_000, "Remera")]).size).toBe(0);
  });
  it("a copied photo at a much lower price is flagged", () => {
    expect(findDuplicates([h(1, "x", 800_000, "Remera"), h(2, "y", 150_000, "Remera")]).get(2)?.length).toBe(1);
  });
});
