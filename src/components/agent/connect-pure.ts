/**
 * "Let me talk to the broker" (databayt/mkan#152) — the words and the readers, pure. Mkan is a free matchmaker: a tenant asks
 * for the broker, the broker says yes, and each gets the other's number in one message. No share, no terms, no "did they
 * sign?"; one friendly check-in to each side the day after. fr and sw are machine-written (native review sheet).
 */
import type { Lang } from "./language";

const ASK_RE =
  /\b(?:talk|speak|chat|call|connect|contact|reach|meet|ask)\b[^.?!]{0,30}\b(?:broker|owner|landlord|agent|commissionn?aire)\b|\b(?:broker|owner|landlord|agent|commissionn?aire)(?:'?s)?\b[^.?!]{0,16}\b(?:number|contact|phone|whatsapp)\b|\b(?:number|contact|phone|whatsapp)\b[^.?!]{0,16}\b(?:of|for|to)\b[^.?!]{0,10}\b(?:broker|owner|landlord|agent)\b|\b(?:nimero|numero|telefone|vugana)\b[^.?!]{0,24}\b(?:komisiyoneri|umukomisiyoneri|nyir'?inzu|nyirayo|broker)\b|^\W*(?:(?:yes|ok|okay|please)\W+)*connect (?:me|us)(?:\W+please)?\W*$|\b(?:komisiyoneri|umukomisiyoneri|nyir'?inzu)\b[^.?!]{0,16}\b(?:nimero|numero|telefone)\b|\b(?:parler|contacter|joindre|appeler)\b[^.?!]{0,20}\b(?:courtier|propri[ée]taire|agent|bailleur)\b|\bnum[ée]ro\b[^.?!]{0,10}\b(?:courtier|propri[ée]taire|agent)\b|\b(?:namba|simu|kuongea|zungumza)\b[^.?!]{0,16}\b(?:dalali|mwenye nyumba)\b|رقم (?:الوسيط|المالك|السمسار)|(?:أكلم|اكلم|أتكلم مع|اتكلم مع|التواصل مع) (?:الوسيط|المالك|السمسار)/i;
const NEG_RE = /\b(?:don'?t|do not|no need|never)\b[^.?!]{0,12}\b(?:talk|call|contact|speak)\b/i;
/** The tenant asks for the broker (or the owner) in so many words. "Can I talk to someone?" is not it: the chat answers that. */
export const wantsBroker = (text: string): boolean => {
  const t = text.replace(/[’`]/g, "'");
  return ASK_RE.test(t) && !NEG_RE.test(t);
};

/** To the broker, in their language: one question, the need in a line, and what a yes does. */
export function connectAskMessage(v: { lang?: string | null; title: string; need?: string | null }): string {
  const l = (v.lang ?? "").toUpperCase();
  const need = v.need?.trim() ? ` ${v.need.trim()}` : "";
  if (l === "FR") return `Bonjour, ici Mkan. Un locataire aimerait vous parler de ${v.title}.${need} Si le logement est libre, pouvons-nous échanger vos numéros ? Répondez oui et nous vous envoyons le sien. C'est gratuit.`;
  if (l === "RW") return `Muraho, ni Mkan. Hari umukiriya ushaka kuvugana namwe kuri ${v.title}.${need} Niba ikiriho, twabahuza mugahana nimero? Musubize yego, tuboherereze iye. Ni ubuntu.`;
  return `Hello, this is Mkan. A tenant would like to talk to you about ${v.title}.${need} If it's still free, may we share your numbers with each other? Reply yes and we send you theirs. It's free.`;
}

/** They asked something back: what the tenant told us, and the question again. */
export function connectExplainMessage(v: { lang?: string | null; need: string }): string {
  const l = (v.lang ?? "").toUpperCase();
  if (l === "FR") return `Voici ce que le locataire nous a dit : ${v.need} Pouvons-nous échanger vos numéros, pour que vous en parliez ensemble ?`;
  if (l === "RW") return `Ibyo umukiriya yatubwiye: ${v.need} Twabahuza mugahana nimero, mukabivugana?`;
  return `This is what the tenant told us: ${v.need} May we share your numbers, so you can talk about the rest?`;
}

/** Yes: the broker gets the tenant's number. */
export function connectedBrokerMessage(v: { lang?: string | null; title: string; tenants: string[] }): string {
  const l = (v.lang ?? "").toUpperCase();
  const who = v.tenants.join(", ");
  if (l === "FR") return `Merci ! Voici le locataire pour ${v.title} : ${who}. Il a aussi votre numéro. Bonne chance !`;
  if (l === "RW") return `Murakoze! Dore umukiriya wa ${v.title}: ${who}. Na we afite nimero yanyu. Amahirwe masa!`;
  return `Thank you! Here is the tenant for ${v.title}: ${who}. They have your number too. Good luck!`;
}

type Say = Record<Lang, string>;
const say = (lang: Lang, s: Say): string => s[lang] ?? s.en;

/** The tenant asked: the broker is being asked. Never a promise of when. */
export const connectPendingText = (lang: Lang, title: string): string =>
  say(lang, {
    en: `Yes, of course. We're asking the broker of "${title}" now. If they agree, we send you each other's number here.`,
    rw: `Yego rwose. Tugiye kubaza komisiyoneri wa "${title}". Niyemera, turaboherereza nimero hano.`,
    fr: `Oui, bien entendu. Nous demandons au courtier de « ${title} ». S'il est d'accord, vous recevez chacun le numéro de l'autre ici.`,
    sw: `Ndiyo. Tunamuuliza dalali wa "${title}" sasa. Akikubali, tutawatumia namba zenu hapa.`,
    ar: `نعم بالتأكيد. نسأل وسيط «${title}» الآن. إن وافق، نرسل لكل منكما رقم الآخر هنا.`,
  });

export const connectStillText = (lang: Lang): string =>
  say(lang, {
    en: "We've asked them and they haven't answered yet. Their number comes to you here as soon as they say yes.",
    rw: "Twaramubajije ntarasubiza. Niyemera, nimero ye turayikoherereza hano.",
    fr: "Nous lui avons demandé, il n'a pas encore répondu. Son numéro arrive ici dès qu'il dit oui.",
    sw: "Tumemuuliza, bado hajajibu. Akikubali, namba yake itakufikia hapa.",
    ar: "سألناه ولم يرد بعد. سيصلك رقمه هنا فور موافقته.",
  });

/** Yes: the tenant gets the broker's name and number, the fee if the broker asks one, and what Mkan costs. */
export function connectedTenantMessage(lang: Lang, v: { title: string; broker: string | null; phone: string; feeLine?: string | null }): string {
  const who = [v.broker, v.phone].filter(Boolean).join(" ");
  const main = say(lang, {
    en: `The broker of "${v.title}" said yes: ${who}. They have your number too. Agree the exact place before you set off.`,
    rw: `Komisiyoneri wa "${v.title}" yemeye: ${who}. Na we afite nimero yawe. Mubanze mwumvikane aho muhurira neza mbere yo kugenda.`,
    fr: `Le courtier de « ${v.title} » est d'accord : ${who}. Il a aussi votre numéro. Convenez du lieu exact avant de partir.`,
    sw: `Dalali wa "${v.title}" amekubali: ${who}. Naye ana namba yako. Kubalianeni mahali hasa kabla ya kuondoka.`,
    ar: `وافق وسيط «${v.title}»: ${who}. ولديه رقمك أيضاً. اتفقا على المكان بالضبط قبل أن تنطلق.`,
  });
  return v.feeLine ? `${main}\n${v.feeLine}` : main;
}

/** The broker would rather not, or never answered: said plainly, with the next step. */
export const connectNoText = (lang: Lang, title: string, silent: boolean): string =>
  say(lang, {
    en: `${silent ? `We couldn't reach the broker of "${title}".` : `The broker of "${title}" prefers not to share a number.`} Want to see another home like it?`,
    rw: `${silent ? `Komisiyoneri wa "${title}" ntitwabashije kumubona.` : `Komisiyoneri wa "${title}" ntashaka gutanga nimero.`} Urashaka kureba indi nzu imeze nka yo?`,
    fr: `${silent ? `Le courtier de « ${title} » reste injoignable.` : `Le courtier de « ${title} » préfère ne pas donner son numéro.`} Voulez-vous voir un autre logement du même genre ?`,
    sw: `${silent ? `Dalali wa "${title}" hatukuweza kumpata.` : `Dalali wa "${title}" hapendi kutoa namba.`} Ungependa kuona nyumba nyingine kama hiyo?`,
    ar: `${silent ? `لم نتمكن من الوصول إلى وسيط «${title}».` : `وسيط «${title}» يفضّل عدم مشاركة رقمه.`} هل تريد رؤية منزل آخر مشابه؟`,
  });

/** The broker said the home is taken: the same plain words a check gets, with the next step. */
export const connectGoneText = (lang: Lang, title: string): string =>
  say(lang, {
    en: `The broker says "${title}" is taken. Want to see another home like it?`,
    rw: `Komisiyoneri aravuga ko "${title}" yafashwe. Urashaka kureba indi nzu imeze nka yo?`,
    fr: `Le courtier dit que « ${title} » est pris. Voulez-vous voir un autre logement du même genre ?`,
    sw: `Dalali anasema "${title}" imechukuliwa. Ungependa kuona nyumba nyingine kama hiyo?`,
    ar: `يقول الوسيط إن «${title}» محجوز. هل تريد رؤية منزل آخر مشابه؟`,
  });

/** Several homes are on the table: whose broker? */
export const connectWhichText = (lang: Lang): string =>
  say(lang, {
    en: "Of course. Which home's broker would you like to talk to?",
    rw: "Yego rwose. Urashaka kuvugana na komisiyoneri w'iyihe nzu?",
    fr: "Bien sûr. Le courtier de quel logement voulez-vous joindre ?",
    sw: "Ndiyo. Ungependa kuongea na dalali wa nyumba ipi?",
    ar: "بالتأكيد. وسيط أي منزل تريد التحدث معه؟",
  });

/** A number another person can ring: never a WhatsApp internal id, never a TikTok pseudo number. */
export const isRealPhone = (phone: string | null | undefined): boolean => /^\+?[1-9]\d{9,12}$/.test((phone ?? "").replace(/[\s-]/g, ""));

/** Asked once per broker, under the tenant's number: the fee is told to the next tenant before they book. */
export function feeQuestion(lang: string | null | undefined): string {
  const l = (lang ?? "").toUpperCase();
  if (l === "FR") return "Une question : demandez-vous des frais de visite ? Répondez avec le montant, ou 0.";
  if (l === "RW") return "Ikibazo kimwe: musaba amafaranga yo gusura? Musubize umubare, cyangwa 0.";
  return "One question: do you ask a fee for the visit? Reply with the amount, or 0.";
}
/** The answer to that question: "5000", "5k", "0", "no", "free". Null when the message is about something else. */
export function readFeeAnswer(text: string): number | null {
  const t = text.trim().toLowerCase().replace(/[.!]+$/, "");
  if (/^(?:0|no|nope|none|free|no fee|it'?s free|oya|ni ubuntu|ubuntu|non|gratuit|rien)$/.test(t)) return 0;
  const m = /^(?:yes[, ]+|yego[, ]+|oui[, ]+|it'?s +)?(\d{1,3}(?:[ ,.]\d{3})|\d{1,5})\s*(k)?\s*(?:rwf|frw|rf|francs?)?$/.exec(t);
  if (!m) return null;
  const n = Number(m[1]!.replace(/[ ,.]/g, "")) * (m[2] ? 1_000 : 1);
  return n >= 1_000 && n <= 50_000 ? n : null;
}

/** The day after: one question, two thumbs. */
export const checkInTenant = (lang: Lang, title: string): string =>
  say(lang, {
    en: `Did you and the broker of "${title}" manage to talk? 👍 or 👎`,
    rw: `Mwashoboye kuvugana na komisiyoneri wa "${title}"? 👍 cyangwa 👎`,
    fr: `Avez-vous pu parler au courtier de « ${title} » ? 👍 ou 👎`,
    sw: `Mliweza kuongea na dalali wa "${title}"? 👍 au 👎`,
    ar: `هل تمكنت من التحدث مع وسيط «${title}»؟ 👍 أو 👎`,
  });
export function checkInBroker(lang: string | null | undefined, title: string): string {
  const l = (lang ?? "").toUpperCase();
  if (l === "FR") return `Avez-vous pu parler au locataire pour ${title} ? 👍 ou 👎`;
  if (l === "RW") return `Mwashoboye kuvugana n'umukiriya wa ${title}? 👍 cyangwa 👎`;
  return `Did you manage to talk to the tenant for ${title}? 👍 or 👎`;
}
export const checkInThanks = (lang: Lang, up: boolean): string =>
  up
    ? say(lang, { en: "Great, thank you!", rw: "Ni byiza cyane, murakoze!", fr: "Super, merci !", sw: "Vizuri sana, asante!", ar: "رائع، شكراً لك!" })
    : say(lang, { en: "Sorry about that. What went wrong? Tell us here.", rw: "Mutubabarire. Byagenze bite? Mutubwire hano.", fr: "Désolés. Qu'est-ce qui n'a pas marché ? Dites-le nous ici.", sw: "Samahani. Nini kilienda vibaya? Tuambie hapa.", ar: "نعتذر. ما الذي حدث؟ أخبرنا هنا." });

/** 👍 / 👎, or a short yes / no, as the answer to the check-in. Anything longer is a message of its own: null. */
export function readThumb(text: string): "up" | "down" | null {
  const t = text.trim().toLowerCase().replace(/[’`]/g, "'");
  if (/👎/u.test(t)) return "down";
  if (/👍/u.test(t)) return "up";
  const bare = t.replace(/[\s.!,]+/g, " ").trim();
  if (/^(?:no|nope|not yet|oya|non|hapana|bado|لا|ليس بعد)(?: (?:we|i) (?:didn't|did not))?$/.test(bare)) return "down";
  if (/^(?:yes|yes we did|we did|yeah|yego|oui|ndiyo|نعم)$/.test(bare)) return "up";
  return null;
}
