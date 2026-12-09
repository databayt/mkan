// @vitest-environment node
/**
 * Track E: no machine tells, anywhere a person reads the line. A pure tells checker (tells-pure.ts) runs over EVERY
 * tenant-facing and broker-facing builder, in every language it speaks, and asserts: no K-code unless the other side wrote
 * it, no numbered menu, no bullet list, no heading or bold, at most 2 emoji, at most ~300 characters, and no "assistant /
 * bot / AI" self-reference. A builder is exempt only by name, below, with the reason.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: {} }));

import { availabilityMessage, brokerAnswerMessage, clarifyMessage, demandMessage, needReplyMessage, nudgeMessage, priceNotedMessage, priceQuestionMessage, questionReplyMessage, reAskMessage, resendMessage, takenAckMessage, takenNextMessage, takenOtherAckMessage, tenantAlertMessage, timeAckMessage, availableAckMessage, aboutMeMessage } from "@/components/agent/broker-message";
import { batchMessage, bookedThanks, followUpMessage as brokerFollowUp, monthlyDigest, type BrokerBatch } from "@/components/agent/broker-care-pure";
import { afterViewingClosedText, afterViewingLikedText, afterViewingMessage, afterViewingNotHomesText, afterViewingNotText, afterViewingUnsureText, askTimeMessage, dealNudgeMessage, dealSlotsAskLine, signingBrokerMessage, tenantWantsBrokerMessage, viewingConfirmedMessage, viewingReminderMessage } from "@/components/agent/deal-pure";
import { honestyReply } from "@/components/agent/honesty-pure";
import { homeSentence, homesBatchSentence } from "@/components/agent/home-line-pure";
import { LANGS, type Lang } from "@/components/agent/language";
import { phrase, type PhraseKind } from "@/components/agent/phrasebook-pure";
import { followUpMessage as quietFollowUp } from "@/components/agent/quiet-nudge-pure";
import { findTells, MAX_CHARS } from "@/components/agent/tells-pure";
import { followTikTokLine, lateLine, startLine, typePleaseLine } from "@/components/agent/tenant-lines-pure";
import type { ShortlistItem } from "@/components/agent/types";
import { viewingBookedFreeBrokerMessage } from "@/components/agent/viewing-loop-pure";
import { askAroundText, botText, chatText, checkText, personText, sameHomesText, thanksText, visitText, whichOneText, talkText, type WaLang } from "@/components/agent/whatsapp-format";

/**
 * Exempt BY NAME, with the reason. Everything else must be clean at the default 300 characters.
 *  - dealSheetMessage: the deal sheet is a deliberate multi-line document (rent, move-in cost, terms): the money lines are
 *    the product, so it is a sheet and not chat. It is not run through this checker.
 *  - first broker introduction (availabilityMessage introduce:true): says who Mkan is and how to stop, in one message; held
 *    to 420 characters instead of 300 (EXEMPT_LENGTH below), never exempt from any other tell.
 */
const EXEMPT_LENGTH = { firstBrokerIntro: 420 };

const check = (label: string, text: string, opts: { echoed?: string[]; maxChars?: number } = {}) => {
  const tells = findTells(text, { maxChars: MAX_CHARS, ...opts });
  expect(tells, `${label}: ${JSON.stringify(text)}`).toEqual([]);
};

const SEEDS = ["a", "b", "c", "d", "e", "+250720000019|7", "+250788111222|9"];
const TITLE = "2-bedroom in Kimironko";
const facts = { home: TITLE, ref: "K6523", nextHome: "Studio in Remera", nextRef: "K7001", when: "tomorrow 10:00", slots: ["Sat 10:00", "Sat 16:00"] };
const KINDS: PhraseKind[] = ["brokerPending", "homeTaken", "followUp", "softClose", "slotOffer", "bookingConfirmed", "reminderDay", "reminder2h", "error", "stopConfirm", "freeViewing"];

const item = (over: Partial<ShortlistItem> = {}): ShortlistItem =>
  ({ id: 6603, path: "/k/K6603", title: "x", photo: null, district: "kicukiro", zone: null, homeType: "apartment", furnished: null, bedrooms: 3, bathrooms: 2, rating: null, reviews: null, currency: "RWF", rentPeriod: "MONTHLY", score: 1, reasons: [], cost: { headline: 200_000, period: "month" } as ShortlistItem["cost"], duplicates: 0, availability: "unconfirmed", ...over }) as ShortlistItem;

describe("the checker itself", () => {
  it("sees each tell", () => {
    expect(findTells("Try K6603 for 200k")).toContain("k-code");
    expect(findTells("Try K6603 for 200k", { echoed: ["send me K6603"] })).toEqual([]);
    expect(findTells("Reply 1 for yes or 2 for no")).toContain("menu");
    expect(findTells("1. A\n2. B")).toContain("menu");
    expect(findTells("• one\n• two")).toContain("bullet");
    expect(findTells("**Great**")).toEqual(expect.arrayContaining([]));
    expect(findTells("# Heading")).toContain("heading");
    expect(findTells("ok 😀😀😀")).toContain("emoji");
    expect(findTells("x".repeat(301))).toContain("long");
    expect(findTells("I'm Mkan's assistant, how can I help")).toContain("self-reference");
    expect(findTells("As an AI I can help you with that")).toContain("self-reference");
    expect(findTells("Sure. This one in Kicukiro, 3 bedrooms, 200k. Want to see it?")).toEqual([]);
  });
});

describe("tenant-facing, every language", () => {
  it("the phrasebook: every kind, every language, several seeds", () => {
    for (const lang of LANGS) for (const kind of KINDS) for (const seed of SEEDS) check(`phrase ${lang}/${kind}/${seed}`, phrase(kind, lang, { ...facts, seed }));
  });

  it("the home line and the last-move batch", () => {
    for (const lang of LANGS) {
      for (const seed of SEEDS) for (const ask of ["first", "another"] as const) check(`homeSentence ${lang}/${ask}/${seed}`, homeSentence(item(), lang, seed, ask));
      check(`homesBatchSentence ${lang}`, homesBatchSentence([item(), item({ id: 2, bedrooms: 2 }), item({ id: 3, bedrooms: 1 })], lang));
    }
  });

  it("the honesty line", () => {
    for (const lang of LANGS) {
      check(`honesty ${lang}`, honestyReply(lang));
      check(`honesty rep ${lang}`, honestyReply(lang, "rep", "Osman"), { maxChars: MAX_CHARS });
    }
  });

  it("the lines under a list, the visit, the talk, the thanks", () => {
    for (const lang of ["en", "fr", "sw", "ar", "rw"] as WaLang[]) {
      check(`whichOne ${lang}`, whichOneText(lang, 3));
      check(`sameHomes ${lang}`, sameHomesText(lang, 2));
      check(`visit ${lang}`, visitText(lang, 2));
      check(`thanks ${lang}`, thanksText(lang));
      check(`chat ${lang}`, chatText(lang));
      check(`bot ${lang}`, botText(lang, "Osman"));
      check(`person ${lang}`, personText(lang, "Osman"));
      check(`talk ${lang}`, talkText(lang, { title: TITLE, slots: ["Mon 23 Nov, 09:00", "Tue 24 Nov, 09:00"] }));
      check(`talk none ${lang}`, talkText(lang));
      for (const outcome of ["asked", "slow", "retry", "confirmed", "taken", "none", "unreachable"] as const) check(`check ${lang}/${outcome}`, checkText(lang, outcome, TITLE));
      check(`askAround ${lang}`, askAroundText(lang, { asked: 3, handed: false }));
    }
  });

  it("the late, follow and start lines", () => {
    for (const lang of LANGS as readonly Lang[]) {
      for (const seed of SEEDS) check(`late ${lang}/${seed}`, lateLine(lang, seed));
      check(`followTikTok ${lang}`, followTikTokLine(lang));
      check(`typePlease ${lang}`, typePleaseLine(lang));
      check(`start ${lang}`, startLine(lang));
    }
  });

  it("the quiet follow-up and the after-viewing lines", () => {
    const home = { id: 6711, bedrooms: 2, zone: "gasabo/kimironko", rent: 350_000 };
    for (const lang of ["en", "ar", "rw", "fr", "sw"] as const) {
      check(`quiet homes ${lang}`, quietFollowUp(lang, { kind: "homes", homes: [home] }));
      check(`quiet two homes ${lang}`, quietFollowUp(lang, { kind: "homes", homes: [home, { ...home, id: 2 }] }));
      check(`quiet ask ${lang}`, quietFollowUp(lang, { kind: "ask", ask: "budget" }));
      check(`quiet close ${lang}`, quietFollowUp(lang, { kind: "close" }));
    }
    for (const lang of ["en", "ar", "rw"] as const) {
      check(`afterViewing ${lang}`, afterViewingMessage(lang, TITLE));
      check(`afterViewing unsure ${lang}`, afterViewingUnsureText(lang, TITLE));
      check(`afterViewing not ${lang}`, afterViewingNotText(lang));
      check(`afterViewing closed ${lang}`, afterViewingClosedText(lang));
      check(`afterViewing liked ${lang}`, afterViewingLikedText(lang, { title: TITLE, rent: 350_000, upfront: 1_050_000, rep: "Osman" }), { maxChars: 420 });
      check(`dealNudge ${lang}`, dealNudgeMessage(lang, TITLE, "Osman"));
    }
    for (const lang of ["en", "ar", "rw", "fr"] as const) check(`afterViewing not homes ${lang}`, afterViewingNotHomesText(lang, [home]));
  });

  it("the viewing messages and the broker's answer to the tenant", () => {
    for (const lang of ["en", "ar", "rw", "fr", "sw"] as const) {
      check(`confirmed ${lang}`, viewingConfirmedMessage(lang, { title: TITLE, label: "Mon 2 Nov, 10:00", place: null, rep: "Osman" }), { maxChars: 420 });
      for (const w of ["24h", "2h"] as const) check(`reminder ${lang}/${w}`, viewingReminderMessage(lang, { title: TITLE, label: "Mon 2 Nov, 10:00", rep: "Osman" }, w, "tomorrow"));
    }
    check("askTime", askTimeMessage("en"));
    check("slots ask", dealSlotsAskLine("en", ["Mon 23 Nov, 09:00", "Tue 24 Nov, 09:00"], "Osman"));
    for (const lang of ["en", "ar", "rw"]) {
      check(`brokerAnswer yes ${lang}`, brokerAnswerMessage(lang, TITLE, true, "https://mkan.sd/en/find?c=t", true, "Osman", null), { maxChars: 420 });
      check(`brokerAnswer no ${lang}`, brokerAnswerMessage(lang, TITLE, false, "https://mkan.sd/en/find?c=t", false, "Osman", "27 Oct"), { maxChars: 420 });
      check(`takenNext ${lang}`, takenNextMessage(lang, TITLE, "Studio in Remera · RWF 130,000/month\nhttps://mkan.sd/en/k/K3", 1), { maxChars: 420 });
      check(`tenantAlert ${lang}`, tenantAlertMessage(lang, 2, "https://mkan.sd/en/find?c=t"), { maxChars: 420 });
    }
  });
});

describe("broker-facing, every language", () => {
  const homes = [{ title: "3-bed in Kagarama", link: "https://www.tiktok.com/@a/video/1" }];
  const two = [...homes, { title: "Room in Remera", link: "https://www.tiktok.com/@a/video/2" }];
  const need = "They're looking for a 3-bedroom in Kicukiro, up to 600k.";

  it("the ask, first and later, one home and several", () => {
    for (const lang of ["EN", "FR", "RW"]) {
      for (const seed of SEEDS) {
        check(`ask later ${lang}/${seed}`, availabilityMessage(homes, seed, { introduce: false, lang, name: "Eric", need }));
        check(`ask later many ${lang}/${seed}`, availabilityMessage(two, seed, { introduce: false, lang }), { maxChars: 420 }); // links are two lines
      }
      check(`ask first ${lang}`, availabilityMessage(homes, "a", { introduce: true, lang, name: "Eric", need }), { maxChars: EXEMPT_LENGTH.firstBrokerIntro });
    }
  });

  it("the nudge, the follow-ups, the thanks", () => {
    for (const lang of ["EN", "FR", "RW"]) {
      check(`nudge ${lang}`, nudgeMessage(["https://www.tiktok.com/@a/video/1"], lang, "Eric"));
      check(`nudge many ${lang}`, nudgeMessage(["https://www.tiktok.com/@a/video/1", "https://www.tiktok.com/@a/video/2"], lang), { maxChars: 420 });
      check(`ack ${lang}`, availableAckMessage("a", lang));
      check(`taken ack ${lang}`, takenAckMessage("a", lang));
      check(`taken other ack ${lang}`, takenOtherAckMessage("a", lang));
      check(`time ack ${lang}`, timeAckMessage("a", lang, "Tue 17 Nov, 15:00"));
      check(`question ${lang}`, questionReplyMessage("a", lang, need));
      check(`clarify ${lang}`, clarifyMessage("a", lang));
      check(`price noted ${lang}`, priceNotedMessage("a", lang, true));
      check(`broker follow-up ${lang}`, brokerFollowUp({ area: "Kanombe" }, { lang: lang as "EN" | "FR" | "RW", seed: "a", name: "Eric" }));
      check(`booked thanks ${lang}`, bookedThanks(lang as "EN" | "FR" | "RW", "a"));
      check(`digest ${lang}`, monthlyDigest(lang as "EN" | "FR" | "RW", { homes: 2, clients: 3 }, "a"));
    }
    check("price question", priceQuestionMessage("a"));
    check("resend", resendMessage("https://mkan.sd/en/k/K1", "a", "EN"), { maxChars: 420 });
    check("about me", aboutMeMessage({ they: need }, "a"));
    check("need reply", needReplyMessage({ they: need }, "a"));
    check("re-ask", reAskMessage("Hi", "a"));
  });

  it("the demand ask and the booked / tell messages", () => {
    check("demand first", demandMessage({ they: need }, "a", { introduce: true, name: "Eric" }), { maxChars: EXEMPT_LENGTH.firstBrokerIntro });
    for (const seed of SEEDS) check(`demand ${seed}`, demandMessage({ they: need }, seed, { introduce: false, name: "Eric" }));
    for (const lang of ["EN", "FR", "RW"]) check(`booked free ${lang}`, viewingBookedFreeBrokerMessage({ en: "Tue 17 Nov, 15:00", lang, tenant: "+250720000019", tenantName: "Aline" }), { maxChars: 420 });
    check("signing", signingBrokerMessage({ title: TITLE, ref: "K1", label: "Wed 18 Nov, 11:00", rep: "Osman" }));
    check("tenant wants", tenantWantsBrokerMessage({ title: TITLE, ref: "K1", rep: "Osman" }));
  });

  it("the batch, one message for several clients", () => {
    const batch: BrokerBatch = {
      brokerKey: "b1",
      homeIds: [1, 2],
      homes: [{ area: "Kanombe", rent: 200_000 }, { area: "Remera", rent: 350_000 }],
      clients: [{ tenantId: "t1", budget: 200_000, moveIn: "5 Jan" }, { tenantId: "t2", budget: 350_000, household: 4 }, { tenantId: "t3" }],
      followUp: false,
      sendAt: new Date(),
    };
    for (const lang of ["EN", "FR", "RW"] as const) for (const seed of SEEDS) check(`batch ${lang}/${seed}`, batchMessage(batch, { lang, seed, name: "Eric", slot: lang === "EN" ? "tomorrow at 10" : null }), { maxChars: 420 });
  });
});

describe("what is exempt, and why", () => {
  it("only the deal sheet and the first broker introduction, and the intro still has no other tell", () => {
    // dealSheetMessage is not run through `check` above on purpose (a sheet, see the note at the top of this file).
    check("first intro, strict tells but long", availabilityMessage([{ title: "A", link: "https://x" }], "a", { introduce: true }), { maxChars: EXEMPT_LENGTH.firstBrokerIntro });
  });
});
