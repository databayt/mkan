// @vitest-environment node
/** prefer-lang-pure.ts — a person's language is stored, and moves only on clear evidence. */
import { describe, expect, it } from "vitest";
import { asksLanguage, canTalk } from "@/components/agent/language";
import { noteWords, resolveLang, type LangPref } from "@/components/agent/prefer-lang-pure";

const run = (...msgs: string[]): LangPref | null => msgs.reduce<LangPref | null>((p, m) => noteWords(p, m), null);

describe("preferred language", () => {
  it("keeps a Kinyarwanda tenant in rw through numbers and ok", () => {
    expect(run("Iyo apartment ya 120k ndayishaka", "150k", "ok")?.lang).toBe("rw");
    expect(run("Iyo apartment ya 120k ndayishaka", "150k", "ok", "K6823", "Kimironko")?.lang).toBe("rw");
  });

  it("reads French as French, not English", () => {
    expect(run("J'aimerais savoir si c'est meublé ?")?.lang).toBe("fr");
  });

  it("keeps an English tenant in en after an area name", () => {
    expect(run("Hello, I need a 2 bedroom near the city", "Kimironko")?.lang).toBe("en");
  });

  it("does not flip on one message in another language, flips on two in a row", () => {
    const one = run("Mwiriwe, ndashaka inzu i Remera", "What is the price of that one?");
    expect(one?.lang).toBe("rw");
    expect(one?.pending).toMatchObject({ lang: "en", n: 1 });
    expect(run("Mwiriwe, ndashaka inzu i Remera", "What is the price of that one?", "Is it still available for me?")?.lang).toBe("en");
  });

  it("a neutral message between two does not break the count, a message back in rw clears it", () => {
    expect(run("Mwiriwe, ndashaka inzu i Remera", "What is the price of that one?", "ok", "Is it still available for me?")?.lang).toBe("en");
    expect(run("Mwiriwe, ndashaka inzu i Remera", "What is the price of that one?", "Ese iracyahari? ntago irahenze", "Is it furnished and is the water included?")?.lang).toBe("rw");
  });

  it("a loan word or a mixed line is not a switch", () => {
    expect(run("Mwiriwe, ndashaka inzu i Remera", "I need a room ndashaka icyumba i Kacyiru", "I need a room ndashaka icyumba i Kacyiru")?.lang).toBe("rw");
  });

  it("an explicit ask switches at once and pins", () => {
    const p = run("Mwiriwe, ndashaka inzu i Remera", "speak English please");
    expect(p).toMatchObject({ lang: "en", explicit: true });
    // pinned: one rw line does not move it, nor two
    expect(run("Mwiriwe, ndashaka inzu i Remera", "in English please", "Ndashaka inzu nziza", "Ese iracyahari?")?.lang).toBe("en");
  });

  it("reads the explicit asks", () => {
    expect(asksLanguage("speak English")).toBe("en");
    expect(asksLanguage("in English please")).toBe("en");
    expect(asksLanguage("mvugishe Ikinyarwanda")).toBe("rw");
    expect(asksLanguage("en français s'il vous plaît")).toBe("fr");
    expect(asksLanguage("kwa Kiswahili")).toBe("sw");
    expect(asksLanguage("بالعربي لو سمحت")).toBe("ar");
    expect(asksLanguage("I need a house in Kimironko")).toBeNull();
    expect(run("Hello I need a room", "mvugishe Ikinyarwanda")).toMatchObject({ lang: "rw", explicit: true });
    expect(run("Hello I need a room", "en français")?.lang).toBe("fr");
    expect(run("Hello I need a room", "kwa Kiswahili")?.lang).toBe("sw");
    expect(run("Hello I need a room", "بالعربي")?.lang).toBe("ar");
  });

  it("ignores emoji, urls and k-codes", () => {
    const p = noteWords({ lang: "rw", at: "x" }, "https://mkan.rw/k/K6823 👍 K6823 150k");
    expect(p?.lang).toBe("rw");
    expect(p?.pending).toBeUndefined();
  });

  it("resolves: stored, else words, else web locale, else English", () => {
    expect(resolveLang({ pref: { lang: "sw", at: "x" }, text: "hello there" })).toBe("sw");
    expect(resolveLang({ text: "Mwiriwe, ndashaka inzu" })).toBe("rw");
    expect(resolveLang({ text: "ok", locale: "ar" })).toBe("ar");
    expect(resolveLang({})).toBe("en");
  });

  it("can talk in all five", () => {
    for (const l of ["en", "rw", "fr", "ar", "sw"]) expect(canTalk(l)).toBe(true);
    expect(canTalk("de")).toBe(false);
  });
});
