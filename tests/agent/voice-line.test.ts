// @vitest-environment node
/** Track E: the home line built in code, the real-time feel, and the video-else-photos choice. */
import { describe, expect, it } from "vitest";
import { BATCH_AFTER_SHOWN, FIRST_SHOW, homeSentence, homesBatchSentence, LAST_MOVE_SHOW, rentWord, showCap } from "@/components/agent/home-line-pure";
import { LANGS } from "@/components/agent/language";
import { BUBBLE_GAP_MS, humanDelayOn, TYPING_MAX_MS, TYPING_MIN_MS, typingDelayMs } from "@/components/agent/typing-pure";
import { pickVisuals } from "@/components/agent/wa-media-pure";
import { findTells } from "@/components/agent/tells-pure";
import type { ShortlistItem } from "@/components/agent/types";

const item = (over: Partial<ShortlistItem> = {}): ShortlistItem =>
  ({ id: 6603, path: "/k/K6603", title: "x", photo: null, district: "kicukiro", zone: null, homeType: "apartment", furnished: null, bedrooms: 3, bathrooms: 2, rating: null, reviews: null, currency: "RWF", rentPeriod: "MONTHLY", score: 1, reasons: [], cost: { headline: 200_000, period: "month" } as ShortlistItem["cost"], duplicates: 0, availability: "unconfirmed", ...over }) as ShortlistItem;

describe("the one-home line", () => {
  it("says area, size and rent the way it is texted, no code, no list, one question", () => {
    for (const lang of LANGS) {
      for (const seed of ["a", "b", "c", "d"]) {
        const t = homeSentence(item(), lang, seed);
        expect(t, `${lang}/${seed}`).toMatch(/200k|٢٠٠k/);
        expect(findTells(t), `${lang}/${seed}: ${t}`).toEqual([]);
        expect((t.match(/[?؟]/g) ?? []).length, t).toBe(1);
      }
    }
    expect(homeSentence(item(), "en", "x")).toMatch(/Kicukiro/);
    expect(homeSentence(item(), "en", "x")).toMatch(/3 bedrooms/);
  });

  it("is seeded: the same chat reads the same, another chat can read differently", () => {
    expect(homeSentence(item(), "en", "s1")).toBe(homeSentence(item(), "en", "s1"));
    const seen = new Set(["a", "b", "c", "d", "e", "f", "g"].map((s) => homeSentence(item(), "en", s)));
    expect(seen.size).toBeGreaterThan(1);
  });

  it("another home reads as another, and a missing fact is left out, never invented", () => {
    expect(homeSentence(item(), "en", "x", "another")).not.toBe(homeSentence(item(), "en", "x", "first"));
    const bare = homeSentence(item({ bedrooms: null, district: null, homeType: null }), "en", "x");
    expect(bare).toMatch(/200k/);
    expect(bare).not.toMatch(/null|undefined|bedroom/);
  });

  it("rents: 200k, 1.2M", () => {
    expect(rentWord(200_000)).toBe("200k");
    expect(rentWord(1_200_000)).toBe("1.2M");
  });

  it("the batch is the last move only: one line, several homes, one question", () => {
    const t = homesBatchSentence([item(), item({ id: 2, bedrooms: 2, rent: undefined, cost: { headline: 150_000, period: "month" } as ShortlistItem["cost"] })], "en");
    expect(t).toMatch(/200k/);
    expect(t).toMatch(/150k/);
    expect(findTells(t)).toEqual([]);
  });

  it("one home first; a batch of three only when three were shown and none picked", () => {
    expect(FIRST_SHOW).toBe(1);
    expect(LAST_MOVE_SHOW).toBe(3);
    expect(showCap(0, false)).toBe(1);
    expect(showCap(1, false)).toBe(1);
    expect(showCap(2, false)).toBe(1);
    expect(showCap(BATCH_AFTER_SHOWN, false)).toBe(3);
    expect(showCap(5, true)).toBe(1);
  });
});

describe("the real-time feel", () => {
  it("scales with length, between 1.5 s and 6 s", () => {
    expect(typingDelayMs(5)).toBe(TYPING_MIN_MS);
    expect(typingDelayMs(80)).toBeGreaterThan(TYPING_MIN_MS);
    expect(typingDelayMs(80)).toBeLessThan(TYPING_MAX_MS);
    expect(typingDelayMs(5000)).toBe(TYPING_MAX_MS);
    expect(typingDelayMs(60)).toBeLessThan(typingDelayMs(120));
  });
  it("counts what the turn already took, so a slow model is not followed by another wait", () => {
    expect(typingDelayMs(100, 2_000)).toBe(typingDelayMs(100) - 2_000);
    expect(typingDelayMs(100, 60_000)).toBe(0);
    expect(typingDelayMs(100, -5)).toBe(typingDelayMs(100));
  });
  it("the gap between the video and the words is short; the delay can be switched off", () => {
    expect(BUBBLE_GAP_MS).toBeLessThan(TYPING_MIN_MS);
    expect(humanDelayOn("off")).toBe(false);
    expect(humanDelayOn("0")).toBe(false);
    expect(humanDelayOn(undefined)).toBe(true);
    expect(humanDelayOn("on")).toBe(true);
  });
});

describe("the video, else a few photos", () => {
  const row = (over = {}) => ({ id: 7, videoUrl: null as string | null, photoUrls: ["https://cdn.x/1.jpg", "https://cdn.x/2.jpg", "https://cdn.x/3.jpg", "https://cdn.x/4.jpg"], ...over });
  it("sends the cleaned video when there is one, and only that", () => {
    const m = pickVisuals(row({ videoUrl: "https://cdn.x/clip.mp4" }));
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ id: 7, kind: "video", ready: true, caption: "" });
  });
  it("else up to three photos, https only, no caption", () => {
    const m = pickVisuals(row({ photoUrls: ["http://insecure/1.jpg", "https://cdn.x/2.jpg", "https://cdn.x/3.jpg", "https://cdn.x/4.jpg", "https://cdn.x/5.jpg"] }));
    expect(m.map((x) => x.url)).toEqual(["https://cdn.x/2.jpg", "https://cdn.x/3.jpg", "https://cdn.x/4.jpg"]);
    expect(m.every((x) => x.kind === "image" && x.caption === "")).toBe(true);
  });
  it("a video that is not an https mp4 is not trusted; no media at all is fine", () => {
    expect(pickVisuals(row({ videoUrl: "http://x/clip.mp4", photoUrls: [] }))).toEqual([]);
    expect(pickVisuals(row({ videoUrl: "https://tiktok.com/@a/video/1", photoUrls: [] }))).toEqual([]);
  });
});
