/**
 * A viewing ask that stalled with nothing booked: the words that move the tenant on — a new time after one
 * passed, a first time when they never gave one, another home when this one is taken. A draft a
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

/** No time on the table, or only one we offered. Promises a check, never that the home is still free. */
export function phrasePickTime(lang: FollowUpLang, ref: string): string {
  if (lang === "ar") return `مرحباً، معك مكان. هل ما زلت تريد معاينة ${ref}؟ أرسل اليوم والساعة المناسبين لك وسنتأكد من السمسار.`;
  if (lang === "rw") return `Muraho, ni Mkan. Uracyashaka gusura ${ref}? Mbwira umunsi n'isaha bikubereye, turabyemeza na komisiyoneri.`;
  if (lang === "fr") return `Bonjour, ici Mkan. Voulez-vous toujours visiter ${ref} ? Dites-moi le jour et l'heure qui vous conviennent, nous confirmerons avec l'agent.`;
  return `Hi, this is Mkan. Do you still want to see ${ref}? Tell me a day and time that suit you and we'll confirm with the broker.`;
}

export function phraseTaken(lang: FollowUpLang, ref: string): string {
  if (lang === "ar") return `مرحباً، معك مكان. للأسف ${ref} لم يعد متاحاً. هل ما زلت تبحث؟ أرسل المنطقة وميزانيتك وسنرسل لك بيوتاً أخرى.`;
  if (lang === "rw") return `Muraho, ni Mkan. Mbabarira, ${ref} yamaze gufatwa. Uracyashaka inzu? Mbwira agace n'amafaranga ufite, nkoherereze izindi.`;
  if (lang === "fr") return `Bonjour, ici Mkan. Désolé, ${ref} est déjà pris. Cherchez-vous toujours ? Dites-moi le quartier et votre budget, je vous en envoie d'autres.`;
  return `Hi, this is Mkan. Sorry, ${ref} has been taken. Are you still looking? Tell me the area and your budget and I'll send you others.`;
}
