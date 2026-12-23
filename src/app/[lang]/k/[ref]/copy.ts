/** The /k page's own words, one map per locale. */
export const K_COPY = {
  en: {
    code: "Code {ref}", taken: "This one is taken.", takenHint: "Here are a few like it that are still free.", takenWords: "Hi, {ref} is taken. Can you show me similar homes?", more: "More homes like this", approx: "Approximate area", ask: "Ask about this home", share: "Send this home to a friend", copied: "Link copied", askShort: "Ask on WhatsApp", shareShort: "Share",
    hostedBy: "Hosted by Mkan", showMore: "Show more", showLess: "Show less", sleep: "Where you'll sleep", offers: "What this place offers", showAll: "Show all {n} amenities", noReviews: "No reviews (yet)", where: "Where you'll be", meetHost: "Meet your host", things: "Things to know", movingIn: "Moving in", bills: "Water and electricity", viewing: "Viewing", nearby: "More homes nearby",
  },
  ar: {
    code: "الرمز {ref}", taken: "تم تأجير هذا المنزل.", takenHint: "هذه منازل مشابهة لا تزال متاحة.", takenWords: "مرحباً، {ref} مؤجَّر. هل تعرض عليّ منازل مشابهة؟", more: "منازل أخرى مثل هذا", approx: "منطقة تقريبية", ask: "اسأل عن هذا المنزل", share: "أرسل هذا المنزل لصديق", copied: "تم نسخ الرابط", askShort: "اسأل على واتساب", shareShort: "مشاركة",
    hostedBy: "المضيف: مكان", showMore: "عرض المزيد", showLess: "عرض أقل", sleep: "أين ستنام", offers: "ما يقدّمه هذا المكان", showAll: "عرض كل المزايا ({n})", noReviews: "لا توجد تقييمات (بعد)", where: "أين ستكون", meetHost: "تعرّف على مضيفك", things: "معلومات يجب معرفتها", movingIn: "عند الانتقال", bills: "الماء والكهرباء", viewing: "المعاينة", nearby: "منازل أخرى قريبة",
  },
  rw: {
    code: "Kode {ref}", taken: "Iyi nzu yamaze gufatwa.", takenHint: "Dore andi asa nayo acyahari.", takenWords: "Mwiriwe, {ref} yamaze gufatwa. Mwanyereka andi asa nayo?", more: "Andi mazu nk'iyi", approx: "Agace kegereye", ask: "Baza kuri iyi nzu", share: "Oherereza inshuti iyi nzu", copied: "Link yakopowe", askShort: "Baza kuri WhatsApp", shareShort: "Sangiza",
    hostedBy: "Wakirwa na Mkan", showMore: "Reba ibindi", showLess: "Garagaza bike", sleep: "Aho uzarara", offers: "Ibyo iyi nzu itanga", showAll: "Reba ibikoresho byose ({n})", noReviews: "Nta bitekerezo (birahaboneka)", where: "Aho uzaba uri", meetHost: "Menya uzakwakira", things: "Ibyo ukwiye kumenya", movingIn: "Kwimukiramo", bills: "Amazi n'amashanyarazi", viewing: "Gusura inzu", nearby: "Andi mazu hafi aha",
  },
  fr: {
    code: "Code {ref}", taken: "Celui-ci est pris.", takenHint: "En voici quelques-uns du même genre, encore libres.", takenWords: "Bonjour, {ref} est pris. Pouvez-vous me montrer des logements similaires ?", more: "Plus de logements comme celui-ci", approx: "Zone approximative", ask: "Se renseigner sur ce logement", share: "Envoyer ce logement à un ami", copied: "Lien copié", askShort: "Demander sur WhatsApp", shareShort: "Partager",
    hostedBy: "Hôte : Mkan", showMore: "Lire la suite", showLess: "Afficher moins", sleep: "Où vous dormirez", offers: "Ce que propose ce logement", showAll: "Afficher les {n} équipements", noReviews: "Pas encore de commentaires", where: "Où vous serez", meetHost: "Faites connaissance avec votre hôte", things: "À savoir", movingIn: "À l'emménagement", bills: "Eau et électricité", viewing: "Visite", nearby: "D'autres logements à proximité",
  },
} as const;

export type KCopy = (typeof K_COPY)[keyof typeof K_COPY];
