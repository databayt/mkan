import { describe, it, expect } from "vitest";
import en from "@/components/internationalization/en.json";
import fr from "@/components/internationalization/fr.json";
import { i18n, localeConfig, isRTL } from "@/components/internationalization/config";
import { formatCurrency, intlLocale, formatTime } from "@/lib/i18n/formatters";
import { detectSource, needsTranslation } from "@/components/translation/util";
import { noteFacts, templateNote } from "@/components/today/note-pure";
import { districtName } from "@/lib/geo/rwanda-places";
import { zoneLabel } from "@/lib/geo/kigali-zones";
import { panelLocale } from "@/components/agent/whatsapp-format";
import { matchedText } from "@/components/agent/demand-pure";
import { brokerOfferLine } from "@/components/agent/brief-pure";
import { dealLang, afterViewingMessage, afterViewingNotText, signingNotedText, afterViewingWantText } from "@/components/agent/deal-pure";

function keyPaths(obj: unknown, prefix = ""): string[] {
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) return [prefix];
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) => keyPaths(v, prefix ? `${prefix}.${k}` : k));
}
const placeholders = (s: string) => (s.match(/\{\{?[^{}]*\}?\}/g) ?? []).sort().join("|");
function strings(obj: unknown, prefix = ""): [string, string][] {
  if (typeof obj === "string") return [[prefix, obj]];
  if (obj === null || typeof obj !== "object") return [];
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) => strings(v, prefix ? `${prefix}.${k}` : k));
}

describe("fr is the fourth site locale", () => {
  it("is registered, left-to-right, after the existing three", () => {
    expect(i18n.locales).toEqual(["en", "ar", "rw", "fr"]);
    expect(localeConfig.fr).toMatchObject({ name: "French", nativeName: "Français", dir: "ltr", flag: "🇫🇷", dateFormat: "dd/MM/yyyy" });
    expect(isRTL("fr")).toBe(false);
  });

  it("fr.json has exactly en.json's keys and placeholders", () => {
    expect(keyPaths(fr)).toEqual(keyPaths(en));
    const frStrings = new Map(strings(fr));
    for (const [path, value] of strings(en)) expect(placeholders(frStrings.get(path) ?? ""), path).toBe(placeholders(value));
  });

  it("calls the AI chat agent the agent, not the driver", () => {
    expect(fr.monetize.score.sinceDriver).toBe("Depuis le nouvel agent (22 nov.)");
  });
});

describe("fr formatting", () => {
  it("uses Rwandan French for Intl and 24-hour times", () => {
    expect(intlLocale("fr")).toBe("fr-RW");
    expect(formatTime("2026-12-16T15:30:00Z", "fr")).toMatch(/^\d{1,2}:30$/);
  });
  it("writes RWF and SDG with French grouping and the code after the number", () => {
    expect(formatCurrency(45000, "fr", "RWF").replace(/\s/g, " ")).toBe("45 000 RWF");
    expect(formatCurrency(1000, "fr", "SDG").replace(/\s/g, " ")).toBe("1 000 SDG");
    // en and rw are untouched
    expect(formatCurrency(45000, "en", "RWF")).toBe("RWF 45,000");
    expect(formatCurrency(45000, "rw", "RWF")).toBe("RWF 45,000");
  });
});

describe("fr place names", () => {
  it("are the English ones", () => {
    expect(districtName("KICUKIRO", "fr")).toBe(districtName("KICUKIRO", "en"));
    expect(zoneLabel("kimironko", "fr")).toBe(zoneLabel("kimironko", "en"));
  });
});

describe("fr content translation", () => {
  it("always translates into fr unless the record is French", () => {
    expect(needsTranslation("Two bedrooms in Remera", "fr", "en")).toBe(true);
    expect(needsTranslation("Two bedrooms in Remera", "fr")).toBe(true);
    expect(needsTranslation("Deux chambres à Remera", "fr", "fr")).toBe(false);
    expect(needsTranslation("Deux chambres à Remera", "en", "fr")).toBe(true);
    expect(detectSource("Deux chambres", "fr")).toBe("fr");
    expect(detectSource("غرفتان", "fr")).toBe("ar");
    // existing behaviour
    expect(detectSource("Inzu nziza", "rw")).toBe("rw");
    expect(detectSource("Nice home")).toBe("en");
  });
});

describe("fr for a /fr visitor", () => {
  it("the Today note is a French template", () => {
    const homes = [
      { id: 1, priceMonth: 150_000, currency: "RWF", bedrooms: 1, place: { en: "Kimironko", ar: "كيميرونكو", rw: "Kimironko", fr: "Kimironko" } },
      { id: 2, priceMonth: 400_000, currency: "RWF", bedrooms: 3, place: { en: "Remera", ar: "ريميرا", rw: "Remera", fr: "Remera" } },
    ];
    const facts = noteFacts("2026-12-16", homes)!;
    expect(facts.areas.fr).toEqual(["Kimironko", "Remera"]);
    const note = templateNote(facts, "fr");
    expect(note).toContain("2 logements");
    expect(note).toContain("Kimironko et Remera");
    expect(note).toContain("RWF 150,000 – RWF 400,000");
    expect(note).toContain("Chambres : 1–3.");
    expect(templateNote(facts, "en")).toContain("We posted 2 homes");
  });

  it("the panel, the chat links and the offer lines speak French", () => {
    expect(panelLocale("fr")).toBe("fr");
    expect(panelLocale("sw")).toBe("en");
    expect(matchedText("fr")).toMatch(/^De nouveaux logements/);
    expect(brokerOfferLine("fr", { place: "Kimironko", bedrooms: 2, priceMonth: 300_000 })).toContain("Un courtier dit en avoir un (2 ch., Kimironko");
    expect(brokerOfferLine("en", { place: null, bedrooms: null, priceMonth: null })).toMatch(/^A broker says/);
  });

  it("the after-viewing lines have French and the other three are unchanged", () => {
    expect(dealLang("fr")).toBe("fr");
    expect(dealLang("sw")).toBe("en");
    expect(afterViewingMessage("fr", "Studio K1")).toBe("Comment s'est passée la visite de « Studio K1 » ? Voulez-vous la prendre, ou ça ne vous convient pas ?");
    expect(afterViewingNotText("fr")).toMatch(/^Merci de me l'avoir dit/);
    expect(afterViewingWantText("fr", "K1")).toContain("« K1 »");
    expect(signingNotedText("fr", { title: "K1", label: "mar. 4 déc.", rep: "Mkan" })).toContain("signature de « K1 »");
    expect(afterViewingMessage("en", "K1")).toBe('How did the viewing of "K1" go? Do you want to take it, or is it not for you?');
  });
});
