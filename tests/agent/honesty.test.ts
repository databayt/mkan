// @vitest-environment node
/**
 * The honesty line (Track E, owner-approved 2026-12-09): the line never volunteers that it is a bot and adds no disclaimer,
 * but when someone sincerely asks, it never claims to be human. It says this is Mkan's chat line and that the broker (a
 * person) meets them at the viewing, then carries on. Detector and answer, in five languages.
 */
import { describe, expect, it } from "vitest";
import { asksIfBot, honestyReply } from "@/components/agent/honesty-pure";
import { detectLang, LANGS } from "@/components/agent/language";
import { findTells } from "@/components/agent/tells-pure";

const ASKS: Record<string, string[]> = {
  en: ["are you a bot?", "Am I talking to a robot", "is this a real person", "are you human?", "Is this AI?", "who am I speaking with, a machine?"],
  rw: ["uri robo?", "uri umuntu cyangwa robo", "uri umuntu nyawe?", "ndavugana n'umuntu cyangwa mudasobwa?"],
  fr: ["vous êtes un robot ?", "t'es un bot ?", "c'est une vraie personne ?", "je parle à un humain ou à une machine ?"],
  sw: ["wewe ni roboti?", "je, wewe ni binadamu?", "naongea na mtu halisi au mashine?"],
  ar: ["هل أنت روبوت؟", "هل انت انسان؟", "اكلم شخص حقيقي ام بوت؟", "هل هذا ذكاء اصطناعي"],
};
const NOT: string[] = ["I need a 2 bedroom in Kimironko", "is the home furnished?", "bonjour, je cherche un studio", "muraho, nshaka inzu", "ما هو سعر الشقة؟", "can I talk to the broker?", "how much is the deposit", "the robot vacuum is included?", "is he a real estate agent?"];

describe("the detector", () => {
  for (const [lang, list] of Object.entries(ASKS)) {
    it(`sees a sincere question in ${lang}`, () => {
      for (const t of list) expect(asksIfBot(t), `${lang}: ${t}`).toBe(true);
    });
  }
  it("does not fire on ordinary messages", () => {
    for (const t of NOT) expect(asksIfBot(t), t).toBe(false);
    expect(asksIfBot("")).toBe(false);
    expect(asksIfBot(null)).toBe(false);
    expect(asksIfBot("x".repeat(400) + " are you a bot")).toBe(false); // a long message is read as a message
  });
});

describe("the answer", () => {
  it("is in the person's language, never claims to be human, never apologises", () => {
    for (const lang of LANGS) {
      const t = honestyReply(lang);
      expect(t.length, lang).toBeGreaterThan(40);
      expect(t.length, lang).toBeLessThan(300);
      expect(detectLang(t, null).lang, lang).toBe(lang);
      expect(t, lang).not.toMatch(/I'?m (a )?(real )?(person|human)|je suis (une personne|humain)|ni umuntu nyawe wandika|أنا (شخص|إنسان)/i);
      expect(t, lang).not.toMatch(/sorry|désolé|mbabarira|samahani|آسف|disclaimer/i);
    }
  });

  it("free mode: says it is Mkan's chat line and the broker, a real person, meets them", () => {
    const en = honestyReply("en");
    expect(en).toMatch(/Mkan's chat line, not a person/);
    expect(en).toMatch(/broker, a real person/);
    expect(en).toMatch(/What kind of home are you after\?$/); // then carries on
    expect(honestyReply("fr")).toMatch(/courtier, une vraie personne/);
    expect(honestyReply("rw")).toMatch(/Umukomisiyoneri/);
    expect(honestyReply("sw")).toMatch(/dalali, mtu halisi/);
    expect(honestyReply("ar")).toMatch(/الوسيط/);
  });

  it("rep mode names the Mkan person who comes", () => {
    expect(honestyReply("en", "rep", "Osman")).toMatch(/Osman from Mkan meets you at the viewing/);
    expect(honestyReply("en", "rep", "Osman")).not.toMatch(/broker, a real person/);
  });

  it("carries no other machine tell", () => {
    for (const lang of LANGS) expect(findTells(honestyReply(lang), { maxChars: 300 }).filter((t) => t !== "self-reference"), lang).toEqual([]);
  });
});
