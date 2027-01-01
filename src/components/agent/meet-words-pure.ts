/**
 * The words around an exact meeting place (databayt/mkan#150) — pure. On 2026-12-15 a tenant walked three hours to a map
 * pin that was only the centre of the area: a pin Mkan is not sure of is never sent, the tenant is asked to wait for the
 * real place, and "I can't find it" gets the broker's number at once, never a guess about how far it is.
 * fr and sw are machine-written (native review sheet).
 */
import type { Lang } from "./language";

/** Said with a booking or a reminder while the exact place is missing. */
export function waitForPlaceLine(lang: Lang): string {
  switch (lang) {
    case "ar":
      return "لم يصلنا الموقع الدقيق للمنزل بعد. طلبناه من الوسيط وسنرسله لك هنا. من فضلك لا تنطلق قبل أن يصلك.";
    case "rw":
      return "Aho inzu iri neza ntiturahamenya. Twabibajije komisiyoneri, turabikoherereza hano. Nyamuneka ntugende utarahabona.";
    case "fr":
      return "Nous n'avons pas encore l'adresse exacte. Nous l'avons demandée au courtier et vous l'enverrons ici. Ne partez pas avant de l'avoir, s'il vous plaît.";
    case "sw":
      return "Bado hatujapata mahali hasa pa nyumba. Tumemuuliza dalali na tutakutumia hapa. Tafadhali usiondoke kabla ya kupata.";
    default:
      return "We don't have the exact place yet. We've asked the broker and will send it to you here. Please don't set off before you have it.";
  }
}

/** Said with a 24 h or 2 h reminder once the place is known, so the tenant has it the day they go. */
export function meetAtLine(lang: Lang, place: string): string {
  const head = { ar: "مكان اللقاء", rw: "Aho muhurira", fr: "Rendez-vous", sw: "Mahali pa kukutana", en: "Meeting place" }[lang];
  return `${head}: ${place}`;
}

/** Two hours before, and still no exact place: said instead of the reminder, with the broker's number. Never a cheerful "see you soon". */
export function noPlaceYetReminder(lang: Lang, v: { title: string; label: string; broker: string | null }): string {
  switch (lang) {
    case "ar":
      return `معاينة «${v.title}» ${v.label}، لكن الوسيط لم يرسل الموقع الدقيق بعد. من فضلك لا تنطلق الآن.${v.broker ? ` يمكنك الاتصال به: ${v.broker}.` : ""} سنكتب لك فور وصوله.`;
    case "rw":
      return `Gusura "${v.title}" ni ${v.label}, ariko komisiyoneri ntaratwoherereza aho inzu iri neza. Nyamuneka ntugende.${v.broker ? ` Wamuhamagara: ${v.broker}.` : ""} Tukwandikira akihatwoherereza.`;
    case "fr":
      return `La visite de « ${v.title} » est prévue ${v.label}, mais le courtier n'a pas encore envoyé l'adresse exacte. Ne partez pas encore, s'il vous plaît.${v.broker ? ` Vous pouvez l'appeler : ${v.broker}.` : ""} Nous vous écrivons dès que nous l'avons.`;
    case "sw":
      return `Ziara ya "${v.title}" ni ${v.label}, lakini dalali bado hajatuma mahali hasa. Tafadhali usiondoke bado.${v.broker ? ` Unaweza kumpigia: ${v.broker}.` : ""} Tutakuandikia tukipata.`;
    default:
      return `Your viewing of "${v.title}" is ${v.label}, but the broker hasn't sent the exact place yet. Please don't set off yet.${v.broker ? ` You can call them: ${v.broker}.` : ""} We'll write as soon as we have it.`;
  }
}

/** A broker who charges to show a home: said to the tenant before they come, apart from Mkan, which is free. */
export function visitFeeLine(lang: Lang, fee: string): string {
  switch (lang) {
    case "ar":
      return `مكان مجاني لك. هذا الوسيط يطلب ${fee} فرنك مقابل الزيارة، تُدفع له عند المنزل.`;
    case "rw":
      return `Mkan ni ubuntu. Uyu mukomisiyoneri asaba ${fee} yo gusura, uyamuha ku nzu.`;
    case "fr":
      return `Mkan est gratuit. Ce courtier demande ${fee} pour la visite, à lui payer sur place.`;
    case "sw":
      return `Mkan ni bure. Dalali huyu anaomba ${fee} kwa ziara, unamlipa kwenye nyumba.`;
    default:
      return `Mkan is free. This broker asks ${fee} for the visit, paid to them at the house.`;
  }
}

/** Asked of the broker, in their language (Kinyarwanda alone, French alone, else English). `now`: the tenant is on the way. */
export function askPlaceMessage(v: { lang?: string | null; title: string; when: string; now?: boolean }): string {
  const l = (v.lang ?? "").toUpperCase();
  if (l === "FR") return v.now ? `Le locataire est en route pour ${v.title} et ne trouve pas la maison. Pouvez-vous l'appeler, ou envoyer ici votre position en direct sur WhatsApp ?` : `Pour la visite de ${v.title} (${v.when}) : pouvez-vous envoyer ici la position de la maison sur WhatsApp, et un lieu connu à côté ? Merci !`;
  if (l === "RW") return v.now ? `Umukiriya ari mu nzira aza kureba ${v.title} ariko yabuze inzu. Mwamuhamagara, cyangwa mukohereza hano location yanyu kuri WhatsApp?` : `Ku gusura ${v.title} (${v.when}): mwatwoherereza location y'inzu kuri WhatsApp, n'ikintu kizwi kiri hafi yayo? Murakoze!`;
  return v.now ? `The tenant is on the way to ${v.title} and can't find the house. Could you call them, or send your live location here on WhatsApp?` : `For the viewing of ${v.title} (${v.when}): could you send the house's location here on WhatsApp, and a known place near it? Thank you!`;
}

/** The broker's reminder 24 h and 2 h before, one message: the time, who comes, and the place (asked for when unknown). */
export function viewingReminderBrokerMessage(v: { lang?: string | null; title: string; when: string; place: string | null; tenant?: string | null }): string {
  const l = (v.lang ?? "").toUpperCase();
  if (l === "FR") {
    return `Rappel : visite de ${v.title}, ${v.when}.${v.tenant ? ` Le locataire : ${v.tenant}.` : ""} ${v.place ? `Rendez-vous : ${v.place}.` : "Envoyez ici la position de la maison sur WhatsApp, et un lieu connu à côté, s'il vous plaît."} Si l'heure ne convient plus ou si le logement est pris, dites-le ici. Merci !`;
  }
  if (l === "RW") {
    return `Turabibutsa: gusura ${v.title} ni ${v.when}.${v.tenant ? ` Umukiriya: ${v.tenant}.` : ""} ${v.place ? `Muzahurira: ${v.place}.` : "Mwatwoherereza hano location y'inzu kuri WhatsApp, n'ikintu kizwi kiri hafi yayo."} Niba igihe kitagikunze cyangwa inzu yarafashwe, mutubwire hano. Murakoze!`;
  }
  return `Reminder: viewing of ${v.title}, ${v.when}.${v.tenant ? ` The tenant: ${v.tenant}.` : ""} ${v.place ? `Meeting at: ${v.place}.` : "Please send the house's location here on WhatsApp, and a known place near it."} If the time no longer works or the home is taken, tell us here. Thank you!`;
}

/** The answer to "I can't find the house": the place when it is known, and the broker's number. Never a distance or a time. */
export function lostReply(lang: Lang, v: { place: string | null; broker: string | null }): string {
  const who = v.broker;
  switch (lang) {
    case "ar":
      return [v.place ? `هذا مكان المنزل: ${v.place}.` : "نعتذر، ليس لدينا الموقع الدقيق بعد، فمن فضلك لا تبتعد أكثر.", who ? `اتصل بالوسيط الآن: ${who}.` : null, "طلبنا منه موقعه الآن وسنرسله لك هنا."].filter(Boolean).join(" ");
    case "rw":
      return [v.place ? `Aho inzu iri: ${v.place}.` : "Mutubabarire, ntituramenya neza aho inzu iri, nyamuneka ntukomeze kugenda.", who ? `Hamagara komisiyoneri ubu: ${who}.` : null, "Tumusabye location ye, turayikoherereza hano."].filter(Boolean).join(" ");
    case "fr":
      return [v.place ? `Voici l'endroit : ${v.place}.` : "Désolés, nous n'avons pas encore l'adresse exacte : n'allez pas plus loin, s'il vous plaît.", who ? `Appelez le courtier maintenant : ${who}.` : null, "Nous lui demandons sa position et vous l'envoyons ici."].filter(Boolean).join(" ");
    case "sw":
      return [v.place ? `Mahali pa nyumba: ${v.place}.` : "Samahani, bado hatuna mahali hasa, tafadhali usiende mbali zaidi.", who ? `Mpigie dalali sasa: ${who}.` : null, "Tunamwomba mahali alipo na tutakutumia hapa."].filter(Boolean).join(" ");
    default:
      return [v.place ? `This is the place: ${v.place}.` : "Sorry, we don't have the exact place yet, so please don't go any further.", who ? `Call the broker now: ${who}.` : null, "We're asking them for their location and will send it to you here."].filter(Boolean).join(" ");
  }
}

const LOST_RE =
  /\b(?:(?:can'?t|cannot|can not|couldn'?t|didn'?t|not) (?:find|found|see|reach(?:ing)?)(?! (?:a|any|another|the broker)\b)|(?:i'?m|i am|we'?re|we are|got) lost|wrong (?:place|location|pin|address|house)|(?:is|it'?s|its) (?:very |so |too )?far|where (?:exactly )?(?:is|are) (?:it|the (?:house|home|place|apartment)|you|he|the broker)(?: exactly| now)?|(?:share|send)(?: me)?(?: the| your| a)? (?:exact )?(?:address|location|pin|map|directions?)|which (?:street|road|gate)|directions?|name of the place)\b|\b(?:nayobye|twayobye|nabuze inzu|twabuze inzu|inzu iri he|ni hehe neza|ohereza location|mumpe location)\b|\b(?:je suis perdue?|je ne trouve pas|o[uù] (?:est|se trouve) (?:la maison|exactement)|envoyez l'adresse)\b|\b(?:nimepotea|siioni nyumba|nyumba iko wapi)\b|ضعت|لا أجد|أين المنزل|وين البيت|أرسل الموقع|العنوان/i;
/** "I can't find it", "the house is very far", "share address": asked around a booked viewing, about the place. */
export const saysLost = (text: string): boolean => LOST_RE.test(text.replace(/[’`]/g, "'"));

const MAP_LINK_RE = /https?:\/\/(?:www\.)?(?:maps\.google\.[a-z.]+|google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps)\S*/i;
/** The map link in a broker's words (a shared WhatsApp location arrives as one: outbox-pure locationText), else null. */
export const mapLinkIn = (text: string): string | null => text.match(MAP_LINK_RE)?.[0] ?? null;

/** The broker's words without the map link and the place name a shared location carries in brackets. */
export const withoutMapLink = (text: string): string =>
  text
    .replace(new RegExp(`${MAP_LINK_RE.source}(?:\\s*\\([^)]*\\))?`, "gi"), " ")
    .replace(/\s+/g, " ")
    .trim();

const PLACE_WORDS = /\b(?:at|near|in front of|behind|next to|opposite|kuri|hafi ya|imbere ya|devant|pr[èe]s de)\b/i;
/** A broker's words as a meeting place: a map link with any short words beside it, or a short line that names a landmark. Null otherwise. */
export function placeIn(text: string): string | null {
  const t = text.replace(/\s+/g, " ").trim();
  const link = mapLinkIn(t);
  if (link) {
    const rest = t.replace(link, " ").replace(/\s+/g, " ").replace(/^[\s,.:()-]+|[\s,.:(-]+$/g, "").trim();
    return rest && rest.length <= 120 ? `${link} (${rest.replace(/[()]/g, "").trim()})` : link;
  }
  if (t.length < 6 || t.length > 160 || t.includes("?") || !PLACE_WORDS.test(t)) return null;
  return t.replace(/^[\s,.!]*(?:yes|ok(?:ay)?|sure|yego|sawa|oui)\b[\s,.!]*/i, "").slice(0, 120) || null;
}
