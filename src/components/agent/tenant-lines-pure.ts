/**
 * The small fixed lines the tenant line adds around a reply (2026-11-29): the late-answer lead, the TikTok follow line,
 * "please type", the START welcome. scripts/wa/tenant-pure.ts has them in en / ar / rw; these wrap it with French and
 * Swahili so a reply in either never carries an English lead or tail (a message in two languages is the tell).
 * The STOP confirmation is the phrasebook's `stopConfirm`.
 */
import { followLine as followBase, lateLead as lateBase, startText as startBase, TIKTOK_PAGE_URL, typePleaseText as typeBase } from "../../../scripts/wa/tenant-pure";
import type { Lang } from "./language";

export const lateLine = (lang: Lang): string => (lang === "fr" ? "Désolé pour la réponse tardive." : lang === "sw" ? "Samahani kwa kuchelewa kujibu." : lateBase(lang));

export const followTikTokLine = (lang: Lang): string =>
  lang === "fr" ? `📲 De nouveaux logements à Kigali chaque jour sur TikTok : ${TIKTOK_PAGE_URL}` : lang === "sw" ? `📲 Nyumba mpya za Kigali kila siku kwenye TikTok: ${TIKTOK_PAGE_URL}` : followBase(lang);

export const typePleaseLine = (lang: Lang): string =>
  lang === "fr"
    ? "Je ne peux lire que les messages écrits. Écrivez ce que vous cherchez : le quartier, le nombre de chambres et votre budget."
    : lang === "sw"
      ? "Ninaweza kusoma ujumbe ulioandikwa tu. Tafadhali andika unachotafuta: eneo, idadi ya vyumba na bajeti yako."
      : typeBase(lang);

export const startLine = (lang: Lang): string =>
  lang === "fr" ? "Bon retour ! Dites-moi le quartier, le nombre de chambres et votre budget." : lang === "sw" ? "Karibu tena! Niambie eneo, idadi ya vyumba na bajeti yako." : startBase(lang);
