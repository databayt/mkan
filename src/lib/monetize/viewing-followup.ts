/**
 * The viewing time passed with nothing booked: the words that ask the tenant for a new one. A draft a
 * person sends from /monetize — nothing here sends. i18n-exempt-file: WhatsApp copy in the tenant's language.
 */
import { viewingLabel } from "@/components/agent/deal-pure";

export type FollowUpLang = "en" | "ar" | "rw" | "fr";

export const followUpLang = (v: unknown): FollowUpLang => (v === "ar" || v === "rw" || v === "fr" ? v : "en");

export function phrasePassed(lang: FollowUpLang, ref: string, at: Date): string {
  const when = viewingLabel(at, lang);
  if (lang === "ar") return `مرحباً، معك مكان. فات موعد معاينة ${ref} (${when}) ولم نثبّته. ما اليوم والساعة المناسبان لك الآن؟`;
  if (lang === "rw") return `Muraho, ni Mkan. Igihe cyo gusura ${ref} (${when}) cyarenze tutarabyemeza. Ni uwuhe munsi n'isaha bikubereye ubu?`;
  if (lang === "fr") return `Bonjour, ici Mkan. L'heure de visite de ${ref} (${when}) est passée sans confirmation. Quel jour et quelle heure vous conviennent maintenant ?`;
  return `Hi, this is Mkan. The viewing time for ${ref} (${when}) passed before we confirmed it. Which day and time suit you now?`;
}
