// @vitest-environment node
/** phrasebook-pure.ts + voice-pure.ts + voice.ts — five languages, a guarded model voice, no repeats, the free viewing line once. */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/components/agent/claude", () => ({
  AGENT_MODEL: "claude-haiku-5-5",
  canSpend: vi.fn(async () => true),
  claudeClient: vi.fn(() => null),
  noteFailure: vi.fn(async () => {}),
  recordSpend: vi.fn(async () => {}),
}));

import { detectLang, LANGS, type Lang } from "@/components/agent/language";
import { allPhrases, freeViewingLine, phrase, shouldPitchFreeViewing, type PhraseKind } from "@/components/agent/phrasebook-pure";
import { guardNotice, isRepeat, mixedLanguage, repeatsSentence } from "@/components/agent/voice-pure";
import { writeNotice } from "@/components/agent/voice";

// These pin the Mkan-person wording: that is MKAN_VIEWING_MODE=rep (free is the default since 2026-12-09).
process.env.MKAN_VIEWING_MODE = "rep";

const facts = { home: "2-bedroom in Kimironko", ref: "K6523", nextHome: "Studio in Remera", nextRef: "K7001", when: "tomorrow 10:00", slots: ["Sat 10:00", "Sat 16:00"] };
const KINDS: PhraseKind[] = ["brokerPending", "homeTaken", "followUp", "softClose", "slotOffer", "bookingConfirmed", "reminderDay", "reminder2h", "error", "stopConfirm", "freeViewing"];

describe("phrasebook", () => {
  it("has every kind in every language, naming the home with its K-code and never a card or #code", () => {
    for (const lang of LANGS) {
      for (const kind of KINDS) {
        const t = phrase(kind, lang, facts);
        expect(t.length, `${lang}/${kind}`).toBeGreaterThan(10);
        expect(t).not.toMatch(/#\s?\d|\bcards?\b|undefined|null/i);
        expect(t.includes("{")).toBe(false);
      }
      // A K-code is an id, not something a person says: the lines name the home in words (2026-12-09).
      expect(phrase("brokerPending", lang, facts)).not.toContain("K6523");
    }
  });

  it("each line reads in its own language (French and Swahili are not English)", () => {
    expect(detectLang(phrase("followUp", "fr")).lang).toBe("fr");
    expect(detectLang(phrase("softClose", "sw")).lang).toBe("sw");
    expect(detectLang(phrase("softClose", "rw")).lang).toBe("rw");
    expect(detectLang(phrase("error", "ar")).lang).toBe("ar");
    expect(detectLang(phrase("brokerPending", "en", facts)).lang).toBe("en");
  });

  it("no phrasebook line mixes languages", () => {
    for (const lang of LANGS) for (const kind of KINDS) expect(mixedLanguage(phrase(kind, lang, facts), [facts.home, facts.nextHome, facts.when, ...facts.slots]), `${lang}/${kind}`).toBe(false);
  });

  it("homeTaken offers the next best home, or a new search", () => {
    expect(phrase("homeTaken", "en", facts)).not.toContain("K7001");
    expect(phrase("homeTaken", "en", facts)).toMatch(/Studio in Remera/);
    expect(phrase("homeTaken", "en", { home: "X", ref: "K1" })).toMatch(/another/);
  });

  it("variants differ", () => {
    for (const l of LANGS) expect(phrase("followUp", l, {}, 0)).not.toBe(phrase("followUp", l, {}, 1));
  });
});

describe("free viewing", () => {
  it("is pitched once, at the first offer to see a home", () => {
    const sent: string[] = [];
    expect(shouldPitchFreeViewing(sent)).toBe(true);
    sent.push(`${phrase("slotOffer", "rw", facts)} ${freeViewingLine("rw")}`);
    expect(shouldPitchFreeViewing(sent)).toBe(false);
  });
  it("any language's pitch counts as said", () => {
    for (const l of LANGS) expect(shouldPitchFreeViewing(["Hi", freeViewingLine(l)])).toBe(false);
    expect(shouldPitchFreeViewing(["Hi", "Which area do you like?"])).toBe(true);
  });
});

describe("repeats", () => {
  const sent = ["Hi, it's Mkan. Did any of the homes I sent fit you?", "Still waiting on the broker for Studio (K7001)."];
  it("flags a sentence already sent and a near copy", () => {
    expect(repeatsSentence("Okay. Did any of the homes I sent fit you?", sent)).toBe(true);
    expect(isRepeat("Hi, it's Mkan. Did any of the homes I sent fit you", sent)).toBe(true);
    expect(isRepeat("Hi, it's Mkan. Did any of the homes I sent fit you?", sent)).toBe(true);
  });
  it("lets a new message through", () => {
    expect(isRepeat("Should I keep looking in Remera?", sent)).toBe(false);
    expect(repeatsSentence("Ok", sent)).toBe(false);
  });
});

describe("mixedLanguage", () => {
  it("catches the real two-language lines", () => {
    expect(mixedLanguage("Mbabarira gutinda kugusubiza. Hi, this is Mkan and we have the homes you asked about.")).toBe(true);
    expect(mixedLanguage("Je cherche une chambre, ndashaka inzu nziza")).toBe(true);
  });
  it("passes one-language lines and loan words", () => {
    expect(mixedLanguage("Thanks for waiting. We have two homes in Kimironko for you.")).toBe(false);
    expect(mixedLanguage("Iyo apartment ya 120k irahari, ndakubwira ibindi.")).toBe(false);
    expect(mixedLanguage("Habari, nyumba hii ina vyumba viwili.")).toBe(false);
  });
});

describe("guardNotice", () => {
  const ctx = { lang: "en" as Lang, sent: [] as string[], lastMessage: "ok thanks" };
  it("accepts a clean notice and strips quotes", () => {
    expect(guardNotice('"Still waiting on the broker for the 2-bedroom (K6523). Will tell you soon."', facts, ctx)).toMatchObject({ ok: true });
  });
  it("refuses a number that is not in the facts", () => {
    expect(guardNotice("The 2-bedroom (K6523) is 180k a month.", facts, ctx)).toMatchObject({ ok: false });
    expect(guardNotice("The 2-bedroom (K6523) is 180k a month.", { ...facts, extra: { price: 180000 } }, ctx)).toMatchObject({ ok: true });
  });
  it("refuses links, #codes, cards, a claim of availability and the wrong language", () => {
    expect(guardNotice("See https://mkan.rw/k/K6523", facts, ctx).ok).toBe(false);
    expect(guardNotice("Still waiting on #6524 from the broker.", facts, ctx).ok).toBe(false);
    expect(guardNotice("Each card shows why it fits.", facts, ctx).ok).toBe(false);
    expect(guardNotice("Good news, K6523 is still available.", facts, ctx).ok).toBe(false);
    expect(guardNotice("Good news, K6523 is still available.", { ...facts, confirmed: true }, ctx).ok).toBe(true);
    expect(guardNotice("Turacyategereje broker wa K6523, ndakubwira.", facts, ctx).ok).toBe(false);
    expect(guardNotice("Mbabarira gutinda kugusubiza. Hi, this is Mkan and we are waiting for the broker.", facts, { ...ctx, lang: "rw" }).ok).toBe(false);
  });
  it("refuses a repeat", () => {
    expect(guardNotice("Still waiting on the broker for K6523. Will tell you soon.", facts, { ...ctx, sent: ["Still waiting on the broker for K6523. Will tell you soon."] }).ok).toBe(false);
  });
});

describe("writeNotice", () => {
  const base = { lang: "en" as Lang, sent: [] as string[], lastMessage: "any news?" };
  const on = async () => true;

  it("uses the model's line when the guard passes", async () => {
    const generate = vi.fn(async () => "Still no word from the broker on the 2-bedroom (K6523). I'll tell you as soon as I know.");
    const n = await writeNotice("brokerPending", facts, base, { allowed: on, generate });
    expect(n.source).toBe("claude");
    expect(generate).toHaveBeenCalledOnce();
    const user = JSON.parse((generate.mock.calls[0] as unknown as string[])[1]!);
    expect(user.facts.ref).toBe("K6523");
    expect(user.tenantLastMessage).toBe("any news?");
  });

  it("falls back to the phrasebook when the guard fails", async () => {
    const n = await writeNotice("brokerPending", facts, base, { allowed: on, generate: async () => "It's only 180k, see https://x.rw" });
    expect(n.source).toBe("phrasebook");
    expect(n.why).toMatch(/guard/);
    expect(n.text).toBe(phrase("brokerPending", "en", facts));
  });

  it("falls back when over budget, when the model is slow, and when it throws", async () => {
    expect((await writeNotice("brokerPending", facts, base, { allowed: async () => false, generate: async () => "x" })).source).toBe("phrasebook");
    vi.useFakeTimers();
    const slowP = writeNotice("brokerPending", facts, base, { allowed: on, generate: () => new Promise(() => {}) });
    await vi.advanceTimersByTimeAsync(4_100);
    expect((await slowP).why).toMatch(/in time/);
    vi.useRealTimers();
    expect((await writeNotice("brokerPending", facts, base, { allowed: on, generate: async () => { throw new Error("boom"); } })).source).toBe("phrasebook");
  });

  it("never sends the model's repeat, and picks the wording the chat has not heard", async () => {
    const first = phrase("followUp", "rw", {}, 0);
    const n = await writeNotice("followUp", {}, { ...base, lang: "rw", sent: [first] }, { allowed: async () => false });
    expect(n.text).toBe(phrase("followUp", "rw", {}, 1));
    const again = await writeNotice("brokerPending", facts, { ...base, sent: [phrase("brokerPending", "en", facts)] }, { allowed: on, generate: async () => phrase("brokerPending", "en", facts) });
    expect(again.source).toBe("phrasebook");
  });

  it("keeps error / STOP / free viewing deterministic and never calls the model", async () => {
    const generate = vi.fn(async () => "x");
    for (const k of ["error", "stopConfirm", "freeViewing"] as const) expect((await writeNotice(k, {}, { ...base, lang: "fr" }, { allowed: on, generate })).text).toBe(phrase(k, "fr"));
    expect(generate).not.toHaveBeenCalled();
  });

  it("writes in the person's language: a rw line passes the rw guard", async () => {
    const n = await writeNotice("brokerPending", facts, { ...base, lang: "rw" }, { allowed: on, generate: async () => "Turacyategereje broker wa 2-bedroom in Kimironko (K6523). Ndakubwira ako kanya ansubije." });
    expect(n.source).toBe("claude");
  });

  it("all kinds come out in every language when the model is off", async () => {
    for (const l of LANGS) for (const k of KINDS) expect((await writeNotice(k, facts, { ...base, lang: l }, { allowed: async () => false })).text.length).toBeGreaterThan(10);
    expect(allPhrases("softClose").length).toBe(15);
  });
});
