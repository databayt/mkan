/**
 * Phase 2 (2026-11-29): the chat speaks the person's language in every line it sends. Replays of the real flips,
 * numbers masked: a Kinyarwanda tenant who wrote "ok" got English; a French tenant got English; an English tenant
 * with an error stays English. Pure: the stored preference (prefer-lang-pure), the phrasebook and the fixed lines.
 */
import { describe, expect, it } from "vitest";
import { detectLang, type Lang } from "@/components/agent/language";
import { noteWords, resolveLang, type LangPref } from "@/components/agent/prefer-lang-pure";
import { allPhrases, freeViewingLine, isFreeViewingLine, phrase, shouldPitchFreeViewing, withFreeViewing, type PhraseKind } from "@/components/agent/phrasebook-pure";
import { mixedLanguage, repeatsSentence } from "@/components/agent/voice-pure";
import { chatText, checkText, formatWhatsApp, homeLines, helloText, sameHomesText, thanksText, unsureText, visitText, waLang, whichOneText, type WaDict } from "@/components/agent/whatsapp-format";
import { viewingNextBrokerTenantMessage, viewingNudgedTenantMessage, viewingWaitMessage, counterOfferMessage, bookingNowMessage, homeGoneMessage } from "@/components/agent/viewing-loop-pure";
import { noReplyMessage } from "@/components/agent/broker-message";
import { followUpMessage } from "@/components/agent/quiet-nudge-pure";
import { dealSlotsAskLine, viewingReminderMessage } from "@/components/agent/deal-pure";
import type { AgentTaskView, ShortlistItem } from "@/components/agent/types";

const read = (turns: string[], first: LangPref | null = null) => turns.reduce<LangPref | null>((p, t) => noteWords(p, t), first);
const langAfter = (turns: string[]) => resolveLang({ pref: read(turns), text: turns.at(-1) });

/** Every fixed line a tenant can get, in one language, for one home. */
const tenantLines = (lang: Lang) => [
  viewingWaitMessage(lang, "2-bedroom in Kimironko"),
  viewingNudgedTenantMessage(lang, "2-bedroom in Kimironko"),
  viewingNextBrokerTenantMessage(lang, "2-bedroom in Kimironko"),
  noReplyMessage(lang, "2-bedroom in Kimironko"),
  counterOfferMessage(lang, { title: "2-bedroom in Kimironko", label: "Tue 17 Nov, 15:00" }),
  bookingNowMessage(lang, "Tue 17 Nov, 15:00", "2-bedroom in Kimironko"),
  homeGoneMessage(lang, "2-bedroom in Kimironko"),
  checkText(lang, "taken", "2-bedroom in Kimironko"),
  checkText(lang, "retry", ""),
  checkText(lang, "asked", "2-bedroom in Kimironko"),
  checkText(lang, "confirmed", "2-bedroom in Kimironko"),
  whichOneText(lang, 2),
  chatText(lang),
  thanksText(lang),
  unsureText(lang),
  visitText(lang, 2),
  sameHomesText(lang, 2),
  helloText(lang),
  followUpMessage(lang, { kind: "ask", ask: "budget" }),
  followUpMessage(lang, { kind: "close" }),
  viewingReminderMessage(lang, { title: "2-bedroom in Kimironko", label: "Tue 17 Nov, 15:00", rep: "Osman" }, "24h"),
  viewingReminderMessage(lang, { title: "2-bedroom in Kimironko", label: "Tue 17 Nov, 15:00", rep: "Osman" }, "2h"),
  dealSlotsAskLine(lang, ["Tue 17 Nov, 10:00", "Tue 17 Nov, 15:00"], "Osman"),
  phrase("stopConfirm", lang),
];

describe("a Kinyarwanda tenant stays in Kinyarwanda (real flip, 11-26)", () => {
  const turns = ["Iyo apartment ya 120k ndayishaka", "150k", "ok"];
  it("the first message sets it and 'ok' and a price never move it", () => {
    expect(langAfter(turns.slice(0, 1))).toBe("rw");
    expect(langAfter(turns.slice(0, 2))).toBe("rw");
    expect(langAfter(turns)).toBe("rw");
  });
  it("every line of the funnel reads Kinyarwanda: broker pending, home taken, follow-up, soft close", () => {
    const lang = langAfter(turns);
    const lines = [
      viewingWaitMessage(lang, "2-bedroom in Kimironko"),
      noReplyMessage(lang, "2-bedroom in Kimironko"),
      homeGoneMessage(lang, "2-bedroom in Kimironko"),
      checkText(lang, "taken", "2-bedroom in Kimironko"),
      chatText(lang),
      followUpMessage(lang, { kind: "close" }),
    ];
    for (const l of lines) {
      expect(detectLang(l, null).lang, l).toBe("rw");
      expect(mixedLanguage(l), l).toBe(false);
    }
  });
});

describe("a French tenant is answered in French, never English", () => {
  it("is French from the first message, and fr is not mapped to en anywhere", () => {
    expect(waLang("J'aimerais savoir si c'est meublé ?")).toBe("fr");
    expect(langAfter(["J'aimerais savoir si c'est meublé ?"])).toBe("fr");
  });
  it("every fixed line is French", () => {
    for (const l of tenantLines("fr")) {
      expect(l, l).not.toMatch(/\b(?:the broker|sorry|your|reminder|please)\b/i);
      expect(mixedLanguage(l), l).toBe(false);
    }
    expect(detectLang(checkText("fr", "taken", "Studio à Remera"), null).lang).toBe("fr");
    expect(detectLang(viewingWaitMessage("fr", "Studio à Remera"), null).lang).toBe("fr");
  });
});

describe("an English tenant with an error stays in English", () => {
  it("the error and the taken line read English", () => {
    expect(langAfter(["Hi, I need a 2 bedroom in Kimironko"])).toBe("en");
    expect(checkText("en", "retry", "")).toMatch(/slipped on my side|didn't catch that/);
    expect(detectLang(checkText("en", "retry", ""), null).lang).toBe("en");
  });
});

describe("Swahili has its own lines too", () => {
  it("no fixed line is English or mixed", () => {
    for (const l of tenantLines("sw")) {
      expect(l, l).not.toMatch(/\b(?:the broker|sorry|your|reminder|please)\b/i);
      expect(mixedLanguage(l), l).toBe(false);
    }
  });
});

describe("no old-style words in any tenant line, in any language", () => {
  it("no '#1234' and no 'cards'", () => {
    for (const lang of ["en", "rw", "fr", "sw", "ar"] as const) {
      for (const l of [...tenantLines(lang), ...(["brokerPending", "homeTaken", "followUp", "softClose", "slotOffer", "bookingConfirmed", "reminderDay", "reminder2h", "error", "stopConfirm", "freeViewing"] as PhraseKind[]).flatMap((k) => allPhrases(k, { home: "2-bedroom in Kimironko", ref: "K6523", when: "Tue 17 Nov, 15:00", slots: ["Tue 17 Nov, 15:00"] }))]) {
        expect(l, l).not.toMatch(/#\s?\d{3,}/);
        expect(l, l).not.toMatch(/\bcards?\b/i);
      }
    }
  });
  it("the chat's self-introductions are gone: no \"I'm Mkan's assistant\" in small talk or the person line", () => {
    for (const lang of ["en", "rw", "fr", "sw", "ar"] as const) {
      expect(chatText(lang)).not.toMatch(/assistant|umufasha|assistante|msaidizi|مساعد/i);
    }
  });
});

describe("the free viewing is said once, at the first viewing offer", () => {
  it("appended to the first offer, never to the next", () => {
    const first = withFreeViewing("Which suits you: Tue 10:00 or Tue 15:00?", "en", []);
    expect(first).toContain(freeViewingLine("en"));
    expect(withFreeViewing("Does Wed 10:00 suit you?", "en", [first])).not.toContain(freeViewingLine("en"));
    expect([first].some(isFreeViewingLine)).toBe(true);
    expect(shouldPitchFreeViewing([first])).toBe(false);
  });
  it("a line that already says it (the deal sheet's 'Viewing: free for you', a list's tail) counts", () => {
    const sheet = "Viewing: free for you. Mkan covers it.";
    expect(withFreeViewing("Which suits you?", "en", [sheet])).not.toContain(freeViewingLine("en"));
    expect(withFreeViewing(`${sheet}\nWhich suits you?`, "en", [])).not.toContain(freeViewingLine("en"));
    expect(withFreeViewing("Reply with a number and I'll check it's still free, then set up a viewing. It's free for you.", "en", [])).not.toContain(freeViewingLine("en"));
  });
  it("in every language", () => {
    for (const lang of ["en", "rw", "fr", "sw", "ar"] as const) {
      const once = withFreeViewing("x y z", lang, []);
      expect(once).toContain(freeViewingLine(lang));
      expect(shouldPitchFreeViewing([once])).toBe(false);
    }
  });
});

describe("the shortlist is in the person's language", () => {
  const item = (id: number): ShortlistItem =>
    ({ id, path: `/en/k/K${id}`, title: `Studio ${id}`, cost: { headline: 120000, period: "month", total: 0, totalHigh: 0, lines: [] }, availability: "unconfirmed", reasons: ["inBudget"], zone: "kimironko", district: "gasabo", lead: { handle: null, sourceUrl: null } }) as unknown as ShortlistItem;
  const dict: WaDict = { reply: {}, ask: {}, demand: {}, refine: {}, clarify: { reply: "", q: {}, options: {} } };
  const view = (n: number) => ({ messages: [{ role: "agent", kind: "shortlist", count: n, at: "x" }], shortlist: Array.from({ length: n }, (_, i) => item(i + 1)), requirements: {} }) as unknown as AgentTaskView;
  it("rw, fr and sw lists have their own tail, not English", () => {
    for (const lang of ["rw", "fr", "sw"] as const) {
      const text = formatWhatsApp(view(2), dict, lang, "https://mkan.sd/c", "https://mkan.sd");
      expect(text, lang).not.toMatch(/Reply with a number|All homes, photos/);
      expect(homeLines([item(1)], lang, "https://mkan.sd")[0]).toContain("120,000");
    }
    expect(formatWhatsApp(view(2), dict, "fr", "https://mkan.sd/c", "https://mkan.sd")).toMatch(/Dites-moi lequel/);
    expect(formatWhatsApp(view(2), dict, "sw", "https://mkan.sd/c", "https://mkan.sd")).toMatch(/Niambie ipi|Niambie/);
  });
});

describe("no repeated sentence from a chat to its next notice", () => {
  it("the phrasebook's two follow-ups never repeat each other", () => {
    for (const lang of ["en", "rw", "fr", "sw", "ar"] as const) {
      expect(repeatsSentence(phrase("followUp", lang, {}, 1), [phrase("followUp", lang, {}, 0)])).toBe(false);
    }
  });
});

describe("the chat eval fails a replay on mixed language or a repeated sentence", () => {
  it("scoreChat carries both checks", async () => {
    const { scoreChat, CHECKS } = await import("../../scripts/agent/eval-chat-score");
    expect(CHECKS).toContain("noMixedLanguage");
    expect(CHECKS).toContain("noRepeatSentence");
    const fixture = { brief: {}, lang: "rw" };
    const clean = scoreChat(
      [
        { role: "tenant", text: "Iyo apartment ya 120k ndayishaka" },
        { role: "bot", text: phrase("brokerPending", "rw", { home: "Studio Remera" }) },
        { role: "tenant", text: "ok" },
        { role: "bot", text: phrase("followUp", "rw") },
      ],
      fixture,
    );
    expect(clean.checks.noMixedLanguage.pass).toBe(true);
    expect(clean.checks.noRepeatSentence.pass).toBe(true);
    const bad = scoreChat(
      [
        { role: "tenant", text: "Iyo apartment ya 120k ndayishaka" },
        { role: "bot", text: "Mbabarira gutinda kugusubiza. Hi, this is Mkan and we help people find a home to rent in Kigali." },
        { role: "tenant", text: "ok" },
        { role: "bot", text: "Hi, this is Mkan and we help people find a home to rent in Kigali." },
      ],
      fixture,
    );
    expect(bad.checks.noMixedLanguage.pass).toBe(false);
    expect(bad.checks.noRepeatSentence.pass).toBe(false);
  });
});
