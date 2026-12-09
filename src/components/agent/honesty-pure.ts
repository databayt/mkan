/**
 * The honesty line (Track E, owner-approved 2026-12-09). Never volunteer being a bot and never add a disclaimer; but
 * when someone sincerely asks whether they are talking to a bot, an AI or a real person, the answer must not claim to
 * be human: this is Mkan's chat line, and a person (the broker) meets them for the viewing. Then the chat carries on.
 *
 * `asksIfBot` is the detector, in the five languages of the line. It reads a question about WHAT the writer is, not a
 * word inside a request ("send me the video on the auto-repair street" is not one). Pure.
 */
import type { Lang } from "./language";

const EN = /\b(?:are|r)\s+(?:you|u|y'?all)\s+(?:a\s+|an\s+)?(?:real|actual|live)?\s*(?:bot|robot|chat\s?bot|ai|a\.i\.|machine|human|person|people|man|woman|computer|automated|automatic|auto[- ]?reply|program|software|real)\b|\b(?:is|am i)\s+(?:this|that|it)\s+(?:a\s+)?(?:real\s+)?(?:bot|robot|chat\s?bot|ai|machine|automatic|automated|person|human|someone real)\b|\bam i (?:talking|speaking|chatting|texting|writing) (?:to|with) (?:a\s+)?(?:bot|robot|machine|ai|human|real|person|someone|an? )|\bis (?:there )?(?:a|any)\s+(?:real\s+)?(?:person|human)\s+(?:there|behind|on the other)|\b(?:real|actual|live)\s+(?:person|human)\s*\?|\bwho(?:'s| is)\s+(?:this|there)\s*\?|\b(?:bot|robot|chatbot|ai)\s+or\s+(?:a\s+)?(?:human|person|real)|\b(?:human|person|real)\s+or\s+(?:a\s+)?(?:bot|robot|ai|machine)|\bwho am i (?:talking|speaking|chatting|texting) (?:to|with)\b[^.?!]{0,30}\b(?:machine|bot|robot|human|person|ai)\b|\bautomatic\s+(?:reply|message|answer)s?\s*\?|\bare you (?:automatic|automated)\b/i;
const RW = /\bni\s+(?:robot|robo|bot|umuntu|machine|mashini)\s+(?:cyangwa|canke|ni)\b|\buri\s+(?:robot|robo|bot|umuntu|mashini)\b|\bese\s+uri\s+(?:robot|bot|umuntu|umuntu\s+nyawe)\b|\bni\s+(?:umuntu|robot|bot)\s+(?:nyawe\s+)?(?:turi|ndi|ndavugana)|\bndavugana\s+(?:n['’]?|na\s+)(?:umuntu|robot|bot|mashini)|\bmvugana\s+n['’]?\s*(?:umuntu|robot|bot)|\bumuntu\s+nyawe\s*\?|\buri\s+umuntu\s+cyangwa\b|\bni\s+robot\b/i;
const FR = /\b(?:vous\s+[eê]tes|t['’]?\s*es|tu\s+es|es-tu|[eê]tes-vous|c['’]?est)\s+(?:un\s+|une\s+)?(?:vrai\s+|vraie\s+)?(?:bot|robot|chatbot|ia|i\.a\.|machine|humain|humaine|personne|r[eé]el|r[eé]elle|automatique|programme|vrai|vraie)\b|\bparle[rz]?-?\s*(?:je|vous)?\s*(?:[aà]|avec)\s+(?:un\s+|une\s+)?(?:vrai\s+|vraie\s+)?(?:bot|robot|machine|ia|humain|personne)\b|\b(?:un\s+)?(?:bot|robot|chatbot|ia)\s+ou\s+(?:un\s+|une\s+)?(?:humain|personne|vrai)|\b(?:humain|personne|vrai(?:e)?)\s+ou\s+(?:un\s+|une\s+)?(?:bot|robot|ia|machine)|\bquelqu['’]un\s+de\s+r[eé]el\b|\br[eé]ponse\s+automatique\s*\?/i;
const SW = /\bwewe\s+ni\s+(?:roboti|bot|mashine|mtu|binadamu|mtu\s+halisi)\b|\bni\s+(?:roboti|bot|mashine|mtu\s+halisi|binadamu)\s+(?:au|ama)\b|\b(?:roboti|bot)\s+(?:au|ama)\s+(?:mtu|binadamu)|\b(?:mtu|binadamu)\s+(?:au|ama)\s+(?:roboti|bot|mashine)|\bnaongea\s+na\s+(?:mtu|roboti|bot|mashine)|\bnazungumza\s+na\s+(?:mtu|roboti|bot|mashine)|\bni\s+mtu\s+halisi\b|\bunaongea\s+kama\s+(?:roboti|bot)|\bwewe\s+ni\s+mtu\b/i;
const AR = /(?:هل|أ)\s*(?:أنت|انت|إنت|حضرتك|هذا|هذه|هاد)\s*(?:إنسان|انسان|بشر|شخص|روبوت|بوت|ذكاء|آلة|الة|حقيقي|بني آدم|رد آلي|رد الي|اوتوماتيك|أوتوماتيك)|(?:بوت|روبوت|ذكاء اصطناعي|رد آلي|رد الي)\s*(?:أم|ام|او|أو)\s*(?:إنسان|انسان|شخص|بشر)|(?:إنسان|انسان|شخص)\s*(?:حقيقي)?\s*(?:أم|ام|او|أو)\s*(?:بوت|روبوت|آلة|ذكاء)|أكلم\s*(?:بوت|روبوت|إنسان|انسان|شخص)|اكلم\s*(?:بوت|روبوت|إنسان|انسان|شخص)|(?:انت|أنت)\s*(?:بوت|روبوت)\s*[؟?]?/u;

/** True when the person is asking what they are talking to. A hint word with no question around it does not count. */
export function asksIfBot(text: string | null | undefined): boolean {
  const t = (text ?? "").trim();
  if (!t || t.length > 200) return false;
  return EN.test(t) || RW.test(t) || FR.test(t) || SW.test(t) || AR.test(t);
}

/** Who the viewing is with, for the one line below. `rep` mode still sends Mkan's person. */
export type Meets = "broker" | "rep";

/**
 * The answer. Not human, no jargon, no disclaimer after it; one line on who they will meet, then back to work.
 * `rep` is Mkan's person (rep mode only). Free mode is the default: the broker meets them.
 */
export function honestyReply(lang: Lang, meets: Meets = "broker", rep = ""): string {
  const who = meets === "rep" && rep ? rep : "";
  switch (lang) {
    case "rw":
      return `Uri kuvugana n'umurongo wa Mkan wo kuri WhatsApp, si umuntu. ${who ? `${who} wo muri Mkan ni we muzahura mu gusura.` : "Umukomisiyoneri wa nyiri inzu ni we muzahura mu gusura, umuntu nyawe."} Ni iyihe nzu ushaka?`;
    case "fr":
      return `Ici c'est la ligne de chat de Mkan, ce n'est pas une personne qui écrit. ${who ? `${who}, de chez Mkan, vous retrouve à la visite.` : "Pour la visite, c'est le courtier, une vraie personne, qui vous retrouve sur place."} Vous cherchez quoi comme logement ?`;
    case "sw":
      return `Hii ni laini ya mazungumzo ya Mkan, si mtu anayeandika. ${who ? `${who} wa Mkan atakutana nawe kwenye kuiona.` : "Kwenye kuiona, dalali, mtu halisi, atakutana nawe hapo."} Unatafuta nyumba ya aina gani?`;
    case "ar":
      return `هذا خط الدردشة الخاص بمكان، وليس شخصًا يكتب لك. ${who ? `${who} من مكان يقابلك في المعاينة.` : "في المعاينة يقابلك الوسيط، شخص حقيقي، في البيت."} أي بيت تبحث عنه؟`;
    default:
      return `This is Mkan's chat line, not a person typing. ${who ? `${who} from Mkan meets you at the viewing.` : "At the viewing you meet the broker, a real person, at the house."} What kind of home are you after?`;
  }
}
