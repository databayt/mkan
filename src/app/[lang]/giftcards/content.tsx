"use client";

import { useState } from "react";
import { ChevronDown, Tent } from "lucide-react";
import MenuPageHeader from "@/components/menu-pages/page-header";
import SiteFooter from "@/components/template/footer/site-footer";
import { useLocale } from "@/components/internationalization/use-locale";
import { useCountry } from "@/hooks/use-country";

const t = {
  en: {
    redeem: "Redeem",
    buyNow: "Buy now",
    title1: "Mkan",
    title2: "gift cards",
    subtitle: "Homes. Experiences. Services. There's even more Mkan to give.",
    giveHeading: "You give. They go.",
    giveBody:
      "Bring the world of Mkan to friends and family. Celebrate holidays, recognize important moments, and inspire travel. Help them go wherever, whenever, since gift cards never expire.",
    business: "Purchasing for business?",
    buyBulk: "Buy gift cards in bulk",
    pickDesign: "Pick your design",
    feat1: "What they want",
    feat1Desc:
      "You choose the design, message, and gift amount. They choose the home, experience, or service.",
    feat2: "Easy to send",
    feat2Desc:
      "Delivers in minutes via text or email. You'll receive a confirmation once it's been received.",
    feat3: "Never expires",
    feat3Desc:
      "Gift credit is available to use whenever they're ready to pack their bags.",
    bizHeading: "Gift cards for business",
    bizBody:
      "Show your appreciation for employees and customers with a gift that's easy to give for any occasion.",
    bizOrders: "For orders SDG 100,000 or more,",
    contactSales: "contact sales.",
    getStarted: "Get started",
    faqTitle: "Frequently asked questions",
    faqMore: "For more questions visit the",
    helpCenter: "Help Center",
  },
  ar: {
    redeem: "استرداد",
    buyNow: "اشترِ الآن",
    title1: "مكان",
    title2: "بطاقات الهدايا",
    subtitle: "منازل. تجارب. خدمات. هناك المزيد من مكان لتقدمه.",
    giveHeading: "أنت تهدي. وهم ينطلقون.",
    giveBody:
      "قدّم عالم مكان لأصدقائك وعائلتك. احتفِ بالمناسبات، وأحيِ اللحظات المهمة، وألهم السفر. ساعدهم على الذهاب أينما وكلما شاؤوا، فبطاقات الهدايا لا تنتهي صلاحيتها.",
    business: "هل تشتري لعملك؟",
    buyBulk: "اشترِ بطاقات الهدايا بالجملة",
    pickDesign: "اختر تصميمك",
    feat1: "ما يريدونه",
    feat1Desc:
      "أنت تختار التصميم والرسالة وقيمة الهدية. وهم يختارون المنزل أو التجربة أو الخدمة.",
    feat2: "سهلة الإرسال",
    feat2Desc:
      "تصل في دقائق عبر الرسائل النصية أو البريد الإلكتروني. ستتلقى تأكيداً بمجرد استلامها.",
    feat3: "لا تنتهي صلاحيتها",
    feat3Desc: "رصيد الهدية متاح للاستخدام متى استعدوا لحزم حقائبهم.",
    bizHeading: "بطاقات الهدايا للأعمال",
    bizBody:
      "أظهر تقديرك للموظفين والعملاء بهدية سهلة التقديم في أي مناسبة.",
    bizOrders: "للطلبات بقيمة ج.س 100,000 أو أكثر،",
    contactSales: "تواصل مع المبيعات.",
    getStarted: "ابدأ",
    faqTitle: "الأسئلة الشائعة",
    faqMore: "لمزيد من الأسئلة قم بزيارة",
    helpCenter: "مركز المساعدة",
  },
  rw: {
    redeem: "Koresha",
    buyNow: "Gura nonaha",
    title1: "Mkan",
    title2: "amakarita y'impano",
    subtitle: "Inzu. Ibikorwa. Serivisi. Hari byinshi bya Mkan watanga.",
    giveHeading: "Wowe utanga. Bo bakagenda.",
    giveBody:
      "Fasha inshuti n'umuryango isi ya Mkan. Wizihize iminsi mikuru, uzirikane ibihe by'ingenzi, kandi utere abandi inyota yo gutembera. Bafashe kujya aho bashaka igihe cyose bashakiye, kuko amakarita y'impano ntarangira.",
    business: "Uragura ku bw'ubucuruzi?",
    buyBulk: "Gura amakarita y'impano ari menshi",
    pickDesign: "Hitamo igishushanyo cyawe",
    feat1: "Ibyo bifuza",
    feat1Desc:
      "Wowe uhitamo igishushanyo, ubutumwa n'agaciro k'impano. Bo bahitamo inzu, igikorwa cyangwa serivisi.",
    feat2: "Biroroshye kohereza",
    feat2Desc:
      "Bigera mu minota mike kuri SMS cyangwa imeri. Uzabona ubutumwa bwemeza ko byakiriwe.",
    feat3: "Ntirirangira",
    feat3Desc:
      "Amafaranga y'impano yo gukoresha igihe cyose biteguye gutegura imizigo yabo.",
    bizHeading: "Amakarita y'impano ku bucuruzi",
    bizBody:
      "Erekana ko ushima abakozi n'abakiriya ukoresheje impano yoroshye gutanga mu bihe byose.",
    bizOrders: "Ku bicuruzwa bya SDG 100,000 cyangwa birenga,",
    contactSales: "vugana n'ishami rishinzwe kugurisha.",
    getStarted: "Tangira",
    faqTitle: "Ibibazo bikunze kubazwa",
    faqMore: "Ku bindi bibazo sura",
    helpCenter: "Ikigo cy'ubufasha",
  },
  fr: {
    redeem: "Utiliser",
    buyNow: "Acheter maintenant",
    title1: "Mkan",
    title2: "cartes cadeaux",
    subtitle: "Logements. Expériences. Services. Mkan a encore plus à offrir.",
    giveHeading: "Vous offrez. Ils partent.",
    giveBody:
      "Faites découvrir l'univers de Mkan à vos proches. Fêtez les occasions spéciales, marquez les moments importants et donnez envie de voyager. Aidez-les à aller où ils veulent, quand ils veulent : les cartes cadeaux n'expirent jamais.",
    business: "Vous achetez pour votre entreprise ?",
    buyBulk: "Acheter des cartes cadeaux en gros",
    pickDesign: "Choisissez votre modèle",
    feat1: "Ce qu'ils veulent",
    feat1Desc:
      "Vous choisissez le modèle, le message et le montant. Ils choisissent le logement, l'expérience ou le service.",
    feat2: "Facile à envoyer",
    feat2Desc:
      "Livrée en quelques minutes par SMS ou par e-mail. Vous recevrez une confirmation dès sa réception.",
    feat3: "N'expire jamais",
    feat3Desc:
      "Le crédit cadeau reste utilisable dès qu'ils sont prêts à faire leurs valises.",
    bizHeading: "Cartes cadeaux pour les entreprises",
    bizBody:
      "Montrez votre reconnaissance à vos employés et à vos clients avec un cadeau facile à offrir en toute occasion.",
    bizOrders: "Pour les commandes de SDG 100,000 ou plus,",
    contactSales: "contactez les ventes.",
    getStarted: "Commencer",
    faqTitle: "Questions fréquentes",
    faqMore: "Pour d'autres questions, consultez le",
    helpCenter: "Centre d'aide",
  },
} as const;

const FAQ_EN = [
  {
    q: "Are gift cards physical or digital?",
    a: "Mkan gift cards are digital and delivered by email or text — there's no physical card.",
  },
  {
    q: "Where can I buy a physical gift card?",
    a: "We currently offer digital gift cards only, which arrive within minutes of purchase.",
  },
  {
    q: "Do gift cards expire?",
    a: "No. Mkan gift card credit never expires and can be used whenever the recipient is ready.",
  },
  {
    q: "Where are gift cards available?",
    a: "Gift cards are available in eligible regions. Availability is shown at checkout.",
  },
  {
    q: "Can I send a gift card to someone who lives in a different country?",
    a: "Yes, as long as the recipient's region supports redeeming Mkan gift cards.",
  },
  {
    q: "How can I check my gift card balance?",
    a: "Sign in and visit your account's payments section to see your current gift credit.",
  },
];

const FAQ_AR = [
  {
    q: "هل بطاقات الهدايا مادية أم رقمية؟",
    a: "بطاقات هدايا مكان رقمية وتُرسل عبر البريد الإلكتروني أو الرسائل النصية — لا توجد بطاقة مادية.",
  },
  {
    q: "أين يمكنني شراء بطاقة هدية مادية؟",
    a: "نقدم حالياً بطاقات هدايا رقمية فقط، تصل خلال دقائق من الشراء.",
  },
  {
    q: "هل تنتهي صلاحية بطاقات الهدايا؟",
    a: "لا. لا ينتهي رصيد بطاقة هدية مكان أبداً ويمكن استخدامه متى استعد المستلم.",
  },
  {
    q: "أين تتوفر بطاقات الهدايا؟",
    a: "تتوفر بطاقات الهدايا في المناطق المؤهلة. يظهر التوفر عند الدفع.",
  },
  {
    q: "هل يمكنني إرسال بطاقة هدية لشخص يعيش في دولة أخرى؟",
    a: "نعم، طالما أن منطقة المستلم تدعم استرداد بطاقات هدايا مكان.",
  },
  {
    q: "كيف يمكنني التحقق من رصيد بطاقة الهدية؟",
    a: "سجّل الدخول وانتقل إلى قسم المدفوعات في حسابك لرؤية رصيد هديتك الحالي.",
  },
];

const FAQ_RW = [
  {
    q: "Amakarita y'impano ni ayo gufata mu ntoki cyangwa ni ay'ikoranabuhanga?",
    a: "Amakarita y'impano ya Mkan ni ay'ikoranabuhanga, yoherezwa kuri imeri cyangwa SMS — nta karita ifatika ibaho.",
  },
  {
    q: "Nagura he ikarita y'impano ifatika?",
    a: "Ubu dutanga amakarita y'impano y'ikoranabuhanga gusa, agera mu minota mike nyuma yo kugura.",
  },
  {
    q: "Amakarita y'impano arangira?",
    a: "Oya. Amafaranga ari ku ikarita y'impano ya Mkan ntarangira kandi ashobora gukoreshwa igihe cyose uyahawe yiteguye.",
  },
  {
    q: "Amakarita y'impano aboneka he?",
    a: "Amakarita y'impano aboneka mu turere dujuje ibisabwa. Aho aboneka herekanwa mu gihe cyo kwishyura.",
  },
  {
    q: "Nshobora koherereza ikarita y'impano umuntu utuye mu kindi gihugu?",
    a: "Yego, mu gihe agace uyihawe arimo kemerera gukoresha amakarita y'impano ya Mkan.",
  },
  {
    q: "Nabwirwa n'iki amafaranga asigaye ku ikarita yanjye y'impano?",
    a: "Injira muri konti yawe, ujye mu gice cy'ubwishyu urebe amafaranga y'impano ufite ubu.",
  },
];

const FAQ_FR = [
  {
    q: "Les cartes cadeaux sont-elles physiques ou numériques ?",
    a: "Les cartes cadeaux Mkan sont numériques et envoyées par e-mail ou par SMS : il n'existe pas de carte physique.",
  },
  {
    q: "Où puis-je acheter une carte cadeau physique ?",
    a: "Nous proposons uniquement des cartes cadeaux numériques, reçues quelques minutes après l'achat.",
  },
  {
    q: "Les cartes cadeaux expirent-elles ?",
    a: "Non. Le crédit d'une carte cadeau Mkan n'expire jamais et peut être utilisé quand le bénéficiaire est prêt.",
  },
  {
    q: "Où les cartes cadeaux sont-elles disponibles ?",
    a: "Les cartes cadeaux sont disponibles dans les régions éligibles. La disponibilité est indiquée au moment du paiement.",
  },
  {
    q: "Puis-je envoyer une carte cadeau à quelqu'un qui vit dans un autre pays ?",
    a: "Oui, tant que la région du bénéficiaire accepte les cartes cadeaux Mkan.",
  },
  {
    q: "Comment vérifier le solde de ma carte cadeau ?",
    a: "Connectez-vous et ouvrez la section paiements de votre compte pour voir votre crédit cadeau actuel.",
  },
];

// Gradient palette for the "Pick your design" gallery — a clone stand-in for
// Airbnb's illustrated card artwork.
const CARD_GRADIENTS = [
  "from-rose-400 via-rose-500 to-rose-600",
  "from-amber-300 via-orange-400 to-rose-500",
  "from-sky-300 via-indigo-400 to-purple-500",
  "from-emerald-300 via-teal-400 to-cyan-500",
  "from-fuchsia-400 via-purple-500 to-indigo-600",
  "from-lime-300 via-emerald-400 to-teal-500",
  "from-orange-300 via-rose-400 to-pink-500",
  "from-slate-400 via-slate-500 to-slate-700",
  "from-yellow-300 via-amber-400 to-orange-500",
];

/**
 * A single Mkan-branded gift-card face — the tent mark + wordmark on a
 * gradient, standing in for Airbnb's illustrated card artwork. Size, rotation,
 * gradient and shadow are supplied by the caller via `className`.
 */
function GiftCardArt({ className = "" }: { className?: string }) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl ${className}`}
    >
      <Tent
        size={28}
        strokeWidth={1.6}
        className="text-white opacity-95"
        aria-hidden="true"
      />
      <span className="text-sm font-bold tracking-wide text-white/95">Mkan</span>
    </div>
  );
}

export default function GiftCardsContent() {
  const { locale } = useLocale();
  const labels = t[locale] ?? t.en;
  const country = useCountry();
  const faqs = locale === "ar" ? FAQ_AR : locale === "rw" ? FAQ_RW : locale === "fr" ? FAQ_FR : FAQ_EN;
  const [open, setOpen] = useState<number | null>(null);

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <MenuPageHeader
        actions={
          <>
            <button className="px-3 py-2 text-sm font-semibold text-gray-900 underline-offset-2 hover:underline">
              {labels.redeem}
            </button>
            <button className="rounded-full bg-[#FF385C] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#E31C5F]">
              {labels.buyNow}
            </button>
          </>
        }
      />

      <main className="flex-1">
        {/* Hero */}
        <section className="mx-auto max-w-3xl px-6 pt-12 text-center md:pt-16">
          <h1 className="text-6xl font-semibold leading-[0.95] tracking-tight text-gray-900 md:text-8xl">
            {labels.title1}
            <br />
            {labels.title2}
          </h1>
          <p className="mx-auto mt-5 max-w-md text-base text-gray-600">
            {labels.subtitle}
          </p>
          <button className="mt-7 rounded-full bg-[#FF385C] px-7 py-3 text-base font-semibold text-white transition-colors hover:bg-[#E31C5F]">
            {labels.buyNow}
          </button>

          {/* Hero cards illustration — three Mkan gift cards fanned out */}
          <div className="relative mx-auto mt-14 flex h-64 max-w-md items-center justify-center">
            <GiftCardArt className="absolute h-40 w-64 -rotate-12 -translate-x-12 bg-gradient-to-br from-emerald-300 via-teal-400 to-green-500 shadow-xl" />
            <GiftCardArt className="absolute h-40 w-64 rotate-12 translate-x-12 translate-y-4 bg-gradient-to-br from-sky-300 via-indigo-400 to-purple-500 shadow-xl" />
            <GiftCardArt className="absolute h-40 w-64 rotate-0 -translate-y-2 bg-gradient-to-br from-rose-400 to-rose-600 shadow-2xl" />
          </div>
        </section>

        {/* You give. They go. */}
        <section className="mx-auto max-w-xl px-6 py-12 text-center">
          <h2 className="text-4xl font-semibold text-gray-900 md:text-5xl">
            {labels.giveHeading}
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-gray-600">
            {labels.giveBody}
          </p>
          <p className="mt-5 text-sm text-gray-600">{labels.business}</p>
          <button className="text-sm font-semibold text-gray-900 underline">
            {labels.buyBulk}
          </button>
        </section>

        {/* Pick your design */}
        <section className="mx-auto max-w-3xl px-6 py-8">
          <h2 className="text-center text-4xl font-semibold text-gray-900 md:text-5xl">
            {labels.pickDesign}
          </h2>
          <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3">
            {CARD_GRADIENTS.map((g, i) => (
              <GiftCardArt
                key={i}
                className={`aspect-[1.6/1] w-full bg-gradient-to-br shadow-sm transition-transform hover:-translate-y-1 ${g}`}
              />
            ))}
          </div>
        </section>

        {/* Features */}
        <section className="mx-auto max-w-3xl px-6 py-12">
          <div className="grid grid-cols-1 gap-8 text-center md:grid-cols-3">
            {[
              { t: labels.feat1, d: labels.feat1Desc },
              { t: labels.feat2, d: labels.feat2Desc },
              { t: labels.feat3, d: labels.feat3Desc },
            ].map((f) => (
              <div key={f.t}>
                <h3 className="text-base font-semibold text-gray-900">{f.t}</h3>
                <p className="mt-2 text-sm leading-relaxed text-gray-500">
                  {f.d}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Gift cards for business */}
        <section className="mx-auto max-w-3xl px-6 py-8">
          <div className="grid grid-cols-1 items-center gap-6 overflow-hidden rounded-3xl bg-gray-50 p-8 md:grid-cols-2 md:p-12">
            <div>
              <h2 className="text-4xl font-semibold leading-tight text-gray-900 md:text-5xl">
                {labels.bizHeading}
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-gray-600">
                {labels.bizBody}
              </p>
              <p className="mt-4 text-sm text-gray-600">
                {country === "RW" ? labels.bizOrders.replace("SDG", "RWF").replace("ج.س", "RWF") : labels.bizOrders}{" "}
                <span className="font-semibold text-gray-900 underline">
                  {labels.contactSales}
                </span>
              </p>
              <button className="mt-5 rounded-xl bg-gray-900 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-black">
                {labels.getStarted}
              </button>
            </div>
            <div className="relative flex h-48 items-center justify-center">
              <div className="absolute h-28 w-48 translate-y-3 rotate-3 rounded-xl bg-gradient-to-br from-sky-300 to-indigo-400 shadow-lg" />
              <div className="absolute h-28 w-48 -rotate-6 rounded-xl bg-gradient-to-br from-rose-400 to-rose-600 shadow-xl" />
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className="mx-auto max-w-4xl px-6 py-16">
          <div className="grid grid-cols-1 gap-8 md:grid-cols-[280px_1fr]">
            <div>
              <h2 className="text-4xl font-semibold leading-tight text-gray-900 md:text-5xl">
                {labels.faqTitle}
              </h2>
              <p className="mt-3 text-sm text-gray-600">
                {labels.faqMore}{" "}
                <span className="font-semibold text-gray-900 underline">
                  {labels.helpCenter}
                </span>
                .
              </p>
            </div>
            <div className="divide-y divide-gray-200 border-t border-gray-200">
              {faqs.map((f, i) => {
                const expanded = open === i;
                return (
                  <div key={i}>
                    <button
                      onClick={() => setOpen(expanded ? null : i)}
                      className="flex w-full items-center justify-between gap-4 py-5 text-start"
                      aria-expanded={expanded}
                    >
                      <span className="text-base text-gray-900">{f.q}</span>
                      <ChevronDown
                        size={20}
                        className={`flex-shrink-0 text-gray-500 transition-transform ${
                          expanded ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                    {expanded && (
                      <p className="pb-5 text-sm leading-relaxed text-gray-600">
                        {f.a}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
