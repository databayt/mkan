/**
 * The small fixed lines the tenant line adds around a reply (2026-11-29): the late-answer lead, the TikTok follow line,
 * "please type", the START welcome. scripts/wa/tenant-pure.ts has them in en / ar / rw; these wrap it with French and
 * Swahili so a reply in either never carries an English lead or tail (a message in two languages is the tell).
 * The STOP confirmation is the phrasebook's `stopConfirm`.
 */
import { TIKTOK_PAGE_URL } from "../../../scripts/wa/tenant-pure";
import type { Lang } from "./language";

/**
 * A reply that reached the tenant late opens with a short human "sorry, just saw this" in the same line as the answer,
 * not a heading of its own (Track E). The wording follows the seed (the chat's phone), so a test reads the same each run.
 */
const LATE: Record<Lang, string[]> = {
  en: ["Sorry, just saw this.", "Sorry for the late reply.", "Sorry, only seeing this now."],
  rw: ["Mbabarira, ndabibonye ubu.", "Mbabarira gutinda kugusubiza.", "Mbabarira, ubu ni bwo mbibonye."],
  fr: ["Désolé, je vois ça seulement maintenant.", "Désolé pour la réponse tardive.", "Pardon, je viens de voir ton message."],
  sw: ["Samahani, nimeona sasa tu.", "Samahani kwa kuchelewa kujibu.", "Pole, nimeona ujumbe sasa."],
  ar: ["آسف، شفت الرسالة الآن فقط.", "آسف على تأخري في الرد.", "عذرًا، ما انتبهت للرسالة إلا الآن."],
};
export const lateLine = (lang: Lang, seed = ""): string => {
  const book = LATE[lang] ?? LATE.en;
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return book[Math.abs(h) % book.length]!;
};

/** Said once per phone, after the first home: a plain sentence and the page, no emoji, no sales voice. */
export const followTikTokLine = (lang: Lang): string =>
  lang === "fr"
    ? `On met de nouveaux logements de Kigali sur TikTok chaque jour, si vous voulez regarder : ${TIKTOK_PAGE_URL}`
    : lang === "sw"
      ? `Tunaweka nyumba mpya za Kigali kwenye TikTok kila siku, ukitaka kuangalia: ${TIKTOK_PAGE_URL}`
      : lang === "ar"
        ? `ننزّل بيوتًا جديدة في كيغالي كل يوم على تيك توك إن حبيت تتفرج: ${TIKTOK_PAGE_URL}`
        : lang === "rw"
          ? `Dushyira amazu mashya y'i Kigali kuri TikTok buri munsi, niba ushaka kuyareba: ${TIKTOK_PAGE_URL}`
          : `We put new Kigali homes on TikTok every day, if you want to browse: ${TIKTOK_PAGE_URL}`;

/** A message the line cannot read (a file, a sticker): one casual line, asking them to type it. */
export const typePleaseLine = (lang: Lang): string =>
  lang === "fr"
    ? "Désolé, je n'arrive pas à ouvrir ça. Vous pouvez me l'écrire ?"
    : lang === "sw"
      ? "Samahani, siwezi kufungua hiyo. Unaweza kuniandikia?"
      : lang === "ar"
        ? "عذرًا، ما قدرت أفتح هذا. ممكن تكتبه لي؟"
        : lang === "rw"
          ? "Mbabarira, ntabwo mbashije kubifungura. Wabyandika?"
          : "Sorry, I can't open that one. Could you type it for me?";

export const startLine = (lang: Lang): string =>
  lang === "fr" ? "Content de vous revoir. Vous cherchez quoi ?" : lang === "sw" ? "Karibu tena! Unatafuta nini?" : lang === "ar" ? "أهلًا بعودتك! عمّ تبحث؟" : lang === "rw" ? "Murakaza neza! Urashaka iki?" : "Welcome back! What are you looking for?";
