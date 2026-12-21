import { describe, expect, it } from "vitest";
import { arabicBrokerFollowUp, arabicBrokerOpener } from "@/components/agent/broker-opener-ar";

const NEED = "شقة بغرفتين في كيميهورورا بحدود 400 ألف فرنك من أول الشهر";
const words = (s: string) => s.split(/\s+/).length;

describe("the Arabic broker opener", () => {
  it.each(["question", "proof", "offer"] as const)("%s: one ask, short, a real need, a way to stop, no link", (angle) => {
    const m = arabicBrokerOpener(angle, NEED, "أحمد");
    expect(m).toContain("السلام عليكم أحمد،");
    expect(m).toContain(NEED);
    expect(m.match(/؟/g)).toHaveLength(1);
    expect(m).toContain("«إيقاف»");
    expect(words(m)).toBeLessThanOrEqual(90);
    expect(m).not.toMatch(/https?:|wa\.me|\+?\d{8,}|\p{Extended_Pictographic}/u);
  });

  it("is not written without a real request", () => {
    expect(() => arabicBrokerOpener("question", " ")).toThrow();
  });

  it("follows up on day 3 with a question and on day 10 with a goodbye", () => {
    expect(arabicBrokerFollowUp(3, NEED)).toMatch(/؟/);
    expect(arabicBrokerFollowUp(10, NEED)).not.toMatch(/؟/);
    expect(arabicBrokerFollowUp(10, NEED)).toMatch(/^السلام عليكم،/);
  });
});
