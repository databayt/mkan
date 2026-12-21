/**
 * The free matchmaker's words and readers, pure (databayt/mkan#152, #175). Since 2026-12-21 (Abdout): when a tenant likes a home
 * each side gets the other's number at once; nobody waits for the broker's yes (49 of 82 asks in 14 days got no answer). No share, no terms, no "did they
 * sign?"; one friendly check-in to each side the day after. fr and sw are machine-written (native review sheet).
 */
import type { Lang } from "./language";

const ASK_RE =
  /\b(?:talk|speak|chat|call|connect|contact|reach|meet|ask)\b[^.?!]{0,30}\b(?:broker|owner|landlord|agent|commissionn?aire)\b|\b(?:broker|owner|landlord|agent|commissionn?aire)(?:'?s)?\b[^.?!]{0,16}\b(?:number|contact|phone|whatsapp)\b|\b(?:number|contact|phone|whatsapp)\b[^.?!]{0,16}\b(?:of|for|to)\b[^.?!]{0,10}\b(?:broker|owner|landlord|agent)\b|\b(?:nimero|numero|telefone|vugana)\b[^.?!]{0,24}\b(?:komisiyoneri|umukomisiyoneri|nyir'?inzu|nyirayo|broker)\b|^\W*(?:(?:yes|ok|okay|please)\W+)*connect (?:me|us)(?:\W+please)?\W*$|\b(?:komisiyoneri|umukomisiyoneri|nyir'?inzu)\b[^.?!]{0,16}\b(?:nimero|numero|telefone)\b|\b(?:parler|contacter|joindre|appeler)\b[^.?!]{0,20}\b(?:courtier|propri[ée]taire|agent|bailleur)\b|\bnum[ée]ro\b[^.?!]{0,10}\b(?:courtier|propri[ée]taire|agent)\b|\b(?:namba|simu|kuongea|zungumza)\b[^.?!]{0,16}\b(?:dalali|mwenye nyumba)\b|رقم (?:الوسيط|المالك|السمسار)|(?:أكلم|اكلم|أتكلم مع|اتكلم مع|التواصل مع) (?:الوسيط|المالك|السمسار)/i;
/**
 * The number asked for with no word for the broker, as people really write it (12-16: "Umpe number ye muvugishe kuri call",
 * "Mpa number ye" were both answered "write connect me with the broker"). "My number is…" is not it.
 */
const NUMBER_RE =
  /\b(?:u?mpa|mu?mpe|umpe|mpera|ndashaka|nshaka|ohereza)\b[^.?!]{0,16}\b(?:number|numero|nimero|telefone|contact)\b|\b(?:number|numero|nimero|telefone) (?:ye|yabo|yiwe)\b|\b(?:mu|na)?muvugishe\b|\b(?:give|send|share|drop|get|have)\b[^.?!]{0,12}\b(?:his|her|their|the)\b[^.?!]{0,10}\b(?:number|contact|phone|whatsapp)\b|\b(?:can|could|may) i (?:call|phone|ring|contact) (?:him|her|them)\b|\b(?:donne[zr]?|envoye[zr]?)[- ](?:moi )?(?:son|leur|le) (?:num[ée]ro|contact)\b|\b(?:nipe|naomba) (?:namba|simu)\b|(?:أعطني|اعطني|ارسل|أرسل) (?:لي )?(?:رقمه|رقمها|رقمهم|الرقم)/i;
const NEG_RE = /\b(?:don'?t|do not|no need|never)\b[^.?!]{0,12}\b(?:talk|call|contact|speak)\b/i;
/** The tenant asks for the broker (or the owner) in so many words. "Can I talk to someone?" is not it: the chat answers that. */
export const wantsBroker = (text: string): boolean => {
  const t = text.replace(/[’`]/g, "'");
  return (ASK_RE.test(t) || NUMBER_RE.test(t)) && !NEG_RE.test(t);
};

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

// ── numbers at the pick (databayt/mkan#175, Abdout 2026-12-21) ───────────────────────────────────

/** At most this many brokers for one tenant in a day: enough for any real search, too few to collect numbers. */
export const EXCHANGES_PER_DAY = 5;

/** The broker's name as a person would say it: whole ("Lyne Real Estate"), no emoji, never a number filed as a name. Null = the number alone. */
export function brokerCalled(name: string | null | undefined): string | null {
  const n = (name ?? "").replace(/[^\p{L}\p{M}\p{N}\s.&'-]/gu, " ").replace(/\s+/g, " ").trim();
  if ((n.match(/\d/g) ?? []).length >= 5 || (n.match(/\p{L}/gu) ?? []).length < 2) return null;
  return n.length <= 40 ? n : n.slice(0, 40).replace(/\s+\S*$/, "");
}

export interface ExchangeWords {
  title: string;
  broker: string | null;
  phone: string;
  /** A broker said it is free in the last 48 h. Otherwise the tenant is told to ask first. */
  confirmed: boolean;
  feeLine?: string | null;
}

/**
 * The tenant's half: who to call, that the broker has their number too, what to ask first, and that nothing is paid before
 * the visit. rw, fr and sw are machine-written (native review sheet).
 */
export function exchangedTenantMessage(lang: Lang, v: ExchangeWords): string {
  const who = [v.broker, v.phone].filter(Boolean).join(" ");
  const free = v.confirmed;
  const main = say(lang, {
    en: `Here's the broker for the ${lower(v.title)}: ${who}. Call or write to them directly, they have your number too. ${free ? "They told us it's free." : "Ask first if it's still free."} Agree the exact place before you go, and don't pay anything before you see it.`,
    rw: `Dore komisiyoneri wa "${v.title}": ${who}. Mumuhamagare cyangwa mumwandikire, na we afite nimero yanyu. ${free ? "Yatubwiye ko igihari." : "Mubanze mumubaze niba igihari."} Mwumvikane aho muhurira mbere yo kugenda, kandi ntimwishyure mutarayibona.`,
    fr: `Voici le courtier pour « ${v.title} » : ${who}. Appelez-le ou écrivez-lui directement, il a aussi votre numéro. ${free ? "Il nous a dit que c'est libre." : "Demandez d'abord si c'est toujours libre."} Convenez du lieu exact avant de partir, et ne payez rien avant d'avoir vu.`,
    sw: `Huyu ndiye dalali wa "${v.title}": ${who}. Mpigie au mwandikie moja kwa moja, naye ana namba yako. ${free ? "Ametuambia bado ipo wazi." : "Kwanza muulize kama bado ipo wazi."} Kubalianeni mahali hasa kabla ya kwenda, na usilipe chochote kabla ya kuiona.`,
    ar: `هذا وسيط «${v.title}»: ${who}. اتصل به أو راسله مباشرة، ولديه رقمك أيضاً. ${free ? "أخبرنا أنه متاح." : "اسأله أولاً إن كان ما زال متاحاً."} اتفقا على المكان بالضبط قبل أن تذهب، ولا تدفع شيئاً قبل أن تراه.`,
  });
  const stay = say(lang, {
    en: "If the language is a problem, write to me here and I'll pass it on.",
    rw: "Niba ururimi ari ikibazo, nyandikira hano mbimugezeho.",
    fr: "Si la langue pose problème, écrivez-moi ici et je lui transmets.",
    sw: "Kama lugha ni shida, niandikie hapa nimfikishie.",
    ar: "إن كانت اللغة عائقاً، اكتب لي هنا وأنا أوصل كلامك.",
  });
  return [main, v.feeLine, stay].filter(Boolean).join("\n");
}
const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

/** The broker's half: one message with a client, their need and number; "taken" is all we ask back. */
export function exchangedBrokerMessage(v: { lang?: string | null; name?: string | null; title: string; need?: string | null; tenant: string; introduce: boolean }): string {
  const l = (v.lang ?? "").toUpperCase();
  const need = v.need?.trim() ? ` ${v.need.trim()}` : "";
  const name = v.name ? ` ${v.name}` : "";
  if (l === "FR") return `Bonjour${name}, ici Mkan.${v.introduce ? " Nous envoyons des locataires aux courtiers de Kigali, gratuitement." : ""} Un client aime votre ${lower(v.title)}.${need} Son numéro : ${v.tenant}. Il a aussi le vôtre, parlez-vous directement. Si c'est déjà pris, répondez « pris ».${v.introduce ? " Dites stop et je n'écris plus." : ""}`;
  if (l === "RW") return `Muraho${name}, ni Mkan.${v.introduce ? " Twohereza abakiriya abakomisiyoneri b'i Kigali, ku buntu." : ""} Hari umukiriya wakunze ${v.title}.${need} Nimero ye: ${v.tenant}. Na we afite iyanyu, muvugane. Niba yarafashwe, musubize "yafashwe".${v.introduce ? " Mwambwire stop ntimwongere kubandikira." : ""}`;
  return `Hi${name}, it's Mkan.${v.introduce ? " We send tenants to Kigali brokers, for free." : ""} A client likes your ${lower(v.title)}.${need} Their number: ${v.tenant}. They have yours too, so talk directly. If it's already taken, just reply "taken".${v.introduce ? " Say stop and I won't write again." : ""}`;
}

/** Five brokers today already: talk to those first. */
export const exchangeLimitText = (lang: Lang): string =>
  say(lang, {
    en: "You have five brokers' numbers from today. Talk to them first, and tell me tomorrow how it went.",
    rw: "Ufite nimero z'abakomisiyoneri batanu b'uyu munsi. Banza uvugane na bo, ejo umbwire uko byagenze.",
    fr: "Vous avez déjà cinq numéros de courtiers aujourd'hui. Parlez-leur d'abord, et dites-moi demain comment ça s'est passé.",
    sw: "Una namba za madalali watano wa leo. Ongea nao kwanza, kesho niambie ilikuwaje.",
    ar: "لديك أرقام خمسة وسطاء من اليوم. تحدث معهم أولاً، وأخبرني غداً كيف سارت الأمور.",
  });

/** The broker said it is free, to a tenant who already has their number. */
export const exchangedFreeText = (lang: Lang, title: string): string =>
  say(lang, {
    en: `Good news: the broker says the ${lower(title)} is still free. Call them soon to agree a time.`,
    rw: `Inkuru nziza: komisiyoneri aravuga ko "${title}" igihari. Mumuhamagare vuba mwumvikane igihe.`,
    fr: `Bonne nouvelle : le courtier dit que « ${title} » est toujours libre. Appelez-le vite pour fixer une heure.`,
    sw: `Habari njema: dalali anasema "${title}" bado ipo wazi. Mpigie mapema mkubaliane muda.`,
    ar: `خبر جيد: يقول الوسيط إن «${title}» ما زال متاحاً. اتصل به قريباً للاتفاق على موعد.`,
  });

/** A plain yes right after ONE home was shown is a like of it, unless the line had asked about its price ("too much?" → "yes"). */
export const likesShownHome = (lastSaid: string | null | undefined): boolean =>
  !/too (?:much|expensive|high|far)|(?:is|was) (?:that|it|the price|this) (?:ok|too)|trop (?:cher|loin)|price ok|birahenze|irahenze|ghali|غال|كثير/i.test(lastSaid ?? "");

// ── passing words between two people who share no language ──────────────────────────────────────

/** What the tenant asked us to pass on, as the broker reads it. */
export function relayBrokerMessage(v: { lang?: string | null; title: string; words: string }): string {
  const l = (v.lang ?? "").toUpperCase();
  if (l === "FR") return `De la part du client pour ${v.title} : « ${v.words} » Répondez ici, nous lui transmettons.`;
  if (l === "RW") return `Umukiriya wa ${v.title} arababwira ati: "${v.words}" Musubize hano, tubimugezeho.`;
  return `From the client for ${v.title}: "${v.words}" Reply here and we pass it on.`;
}
export const relayTenantMessage = (lang: Lang, title: string, words: string): string =>
  say(lang, {
    en: `The broker for the ${lower(title)} says: "${words}"`,
    rw: `Komisiyoneri wa "${title}" aravuga ati: "${words}"`,
    fr: `Le courtier pour « ${title} » dit : « ${words} »`,
    sw: `Dalali wa "${title}" anasema: "${words}"`,
    ar: `يقول وسيط «${title}»: "${words}"`,
  });
