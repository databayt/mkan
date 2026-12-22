import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { ArrowLeft, CalendarCheck, MapPin, Tag } from "lucide-react";
import { db } from "@/lib/db";
import { createMetadata } from "@/lib/metadata";
import { getDictionary } from "@/components/internationalization/dictionaries";
import type { Locale } from "@/components/internationalization/config";
import { BlurImage } from "@/components/atom/blur-image";
import { formatCurrency, formatNumber } from "@/lib/i18n/formatters";
import { listingPath } from "@/lib/listing-code";
import { districtName } from "@/lib/geo/rwanda-places";
import { zoneLabel } from "@/lib/geo/kigali-zones";
import { longStayCost, type CostLine } from "@/components/agent/cost";
import { fill } from "@/components/agent/format";
import ListingsHeader from "@/components/listings/listings-header";
import { homeIdOfRef } from "@/components/agent/home-path";
import { LEAD_SOURCES } from "@/components/agent/search";
import { continueOnWhatsApp } from "@/components/agent/wa-link";
import { brokerSendMode } from "@/components/agent/broker-sends";
import { K_PAGE_MARK } from "@/components/agent/whatsapp-format";
import { coverPhoto, hasHomePhotos } from "@/lib/home-photos";
import { redactPublic, scrubTitle } from "@/lib/redact";
import { Signal } from "@/components/analytics/signal";
import TrackView from "@/components/analytics/track-view";
import { WhatsAppCta } from "./whatsapp-cta";
import { ShareHome } from "./share-home";
import { HomeGallery } from "./home-gallery";
import { GALLERY_COPY } from "./home-gallery-copy";
import { VideoHero } from "@/components/listings/video-hero";
import { pickSimilar } from "./similar-pure";
import { brokerAnswers } from "@/components/agent/broker";
import { loadPriceModel, priceCheck } from "@/lib/pricing/price-check";
import { canSay, MIN_SAY_COMPS, roundRange } from "@/lib/pricing/price-say-pure";
import { isCheckedRecently } from "@/lib/trust/trust-pure";

/**
 * Mkan's own page for a broker home — /en/k/K5808 (Abdout, 2026-11-01). Every link a tenant
 * can follow to a broker's home comes here instead of the broker's ad, whose caption carries the
 * broker's phone: the home's photos, facts and move-in cost, and "check it's free" on Mkan's
 * WhatsApp line, which opens that home by its code. Never the broker's handle, ad or number.
 * Out of search engines until the trust gate publishes it (listing-gate-pure.ts, 2026-11-15); a published
 * broker home stays here too — /listings/<code> sends it back, since that page is built for nightly stays.
 */

interface HomePageProps {
  params: Promise<{ lang: Locale; ref: string }>;
}

const COPY = {
  en: { code: "Code {ref}", taken: "This one is taken.", takenHint: "Here are a few like it that are still free.", takenWords: "Hi, {ref} is taken. Can you show me similar homes?", more: "More homes like this", approx: "Approximate area", mute: "Mute", unmute: "Turn sound on", ask: "Ask about this home", video: "Video of the home", share: "Send this home to a friend", copied: "Link copied", askShort: "Ask on WhatsApp", shareShort: "Share" },
  ar: { code: "الرمز {ref}", taken: "تم تأجير هذا المنزل.", takenHint: "هذه منازل مشابهة لا تزال متاحة.", takenWords: "مرحباً، {ref} مؤجَّر. هل تعرض عليّ منازل مشابهة؟", more: "منازل أخرى مثل هذا", approx: "منطقة تقريبية", mute: "كتم الصوت", unmute: "تشغيل الصوت", ask: "اسأل عن هذا المنزل", video: "فيديو المنزل", share: "أرسل هذا المنزل لصديق", copied: "تم نسخ الرابط", askShort: "اسأل على واتساب", shareShort: "مشاركة" },
  rw: { code: "Kode {ref}", taken: "Iyi nzu yamaze gufatwa.", takenHint: "Dore andi asa nayo acyahari.", takenWords: "Mwiriwe, {ref} yamaze gufatwa. Mwanyereka andi asa nayo?", more: "Andi mazu nk'iyi", approx: "Agace kegereye", mute: "Funga ijwi", unmute: "Fungura ijwi", ask: "Baza kuri iyi nzu", video: "Videwo y'inzu", share: "Oherereza inshuti iyi nzu", copied: "Link yakopowe", askShort: "Baza kuri WhatsApp", shareShort: "Sangiza" },
  fr: { code: "Code {ref}", taken: "Celui-ci est pris.", takenHint: "En voici quelques-uns du même genre, encore libres.", takenWords: "Bonjour, {ref} est pris. Pouvez-vous me montrer des logements similaires ?", more: "Plus de logements comme celui-ci", approx: "Zone approximative", mute: "Couper le son", unmute: "Activer le son", ask: "Se renseigner sur ce logement", video: "Vidéo du logement", share: "Envoyer ce logement à un ami", copied: "Lien copié", askShort: "Demander sur WhatsApp", shareShort: "Partager" },
} as const;

const fetchHome = cache(async (id: number) =>
  db.listing
    .findUnique({
      where: { id },
      select: {
        id: true,
        code: true,
        sourceListingId: true,
        title: true,
        description: true,
        photoUrls: true,
        videoUrl: true,
        videoPosterUrl: true,
        propertyType: true,
        currency: true,
        rentPeriod: true,
        priceMonth: true,
        bedrooms: true,
        bathrooms: true,
        isPublished: true,
        source: true,
        lostAt: true,
        depositMonths: true,
        commissionPct: true,
        noCommission: true,
        viewingFee: true,
        waterIncluded: true,
        electricityIncluded: true,
        location: { select: { state: true, sector: true, neighbourhood: true } },
        brokers: { where: { role: "OWNER" }, select: { id: true }, take: 1 },
      },
    })
    .catch(() => null),
);

type Home = NonNullable<Awaited<ReturnType<typeof fetchHome>>>;

// Published or not: a broker home always lives here, never on the nightly listing page (2026-11-15).
const isBrokerHome = (h: Home) => (LEAD_SOURCES as readonly string[]).includes(h.source ?? "") && h.rentPeriod === "MONTHLY";

/**
 * The home's price check and trust facts (docs/trust.md). Each is hidden cleanly: no saved price model, a
 * failed or slow read, or no broker yes inside 72 h shows nothing. "Checked today" is a BROKER'S answer
 * (brokerAnswers), never lastAvailabilityConfirmedAt, which imports stamp at scrape time.
 */
async function trustFacts(h: Home) {
  const withTimeout = <T,>(p: Promise<T>) => Promise.race([p, new Promise<null>((res) => setTimeout(() => res(null), 2_500))]);
  const priced = h.rentPeriod === "MONTHLY" && h.currency === "RWF" && !!h.priceMonth;
  const [check, answers] = await Promise.all([
    priced
      ? withTimeout(
          loadPriceModel(db).then((m) => (m ? priceCheck(db, m, { listingId: h.id }) : null)),
        ).catch(() => null)
      : Promise.resolve(null),
    withTimeout(brokerAnswers([h.id])).catch(() => null),
  ]);
  const yes = answers?.get(h.id);
  const range = check && canSay(check) ? roundRange(check.low, check.high) : null;
  return {
    checkedToday: yes?.status === "AVAILABLE" && isCheckedRecently(yes.at),
    price: check && range ? { ...range, n: check.n, verdict: check.verdict, tooGood: check.tooGood } : null,
  };
}

const langOf = (lang: string): "en" | "ar" | "rw" | "fr" => (lang === "ar" || lang === "rw" || lang === "fr" ? lang : "en");

function placeOf(h: Home, lang: "en" | "ar" | "rw" | "fr"): string | null {
  const zone = zoneLabel(h.location?.neighbourhood ?? h.location?.sector ?? null, lang);
  if (zone) return zone;
  const district = (h.location?.state ?? "").toUpperCase();
  return district ? districtName(district, lang) || h.location?.state || null : null;
}

/** Free broker homes near a taken one's size and rent (similar-pure.ts picks the 3). */
async function similarHomes(home: Home) {
  const district = home.location?.state ?? null;
  const rows = await db.listing.findMany({
    where: {
      id: { not: home.id },
      lostAt: null,
      rentPeriod: "MONTHLY",
      currency: "RWF",
      source: { in: [...LEAD_SOURCES] },
      sourceUrl: { not: null },
      ...(home.priceMonth ? { priceMonth: { gte: Math.round(home.priceMonth * 0.6), lte: Math.round(home.priceMonth * 1.4) } } : {}),
      location: { city: { equals: "Kigali", mode: "insensitive" }, ...(district ? { state: { equals: district, mode: "insensitive" } } : {}) },
    },
    select: {
      id: true, title: true, propertyType: true, rentPeriod: true, priceMonth: true, bedrooms: true, lostAt: true, photoUrls: true, videoPosterUrl: true,
      location: { select: { state: true, sector: true, neighbourhood: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: 30,
  });
  return pickSimilar(
    { id: home.id, priceMonth: home.priceMonth, bedrooms: home.bedrooms, district },
    rows.map((r) => ({ ...r, district: r.location?.state ?? null })),
  );
}

export async function generateMetadata({ params }: HomePageProps): Promise<Metadata> {
  const { lang, ref } = await params;
  const id = homeIdOfRef(ref);
  const home = id ? await fetchHome(id) : null;
  const path = `/k/${encodeURIComponent(ref)}`;
  if (!home || !isBrokerHome(home)) return createMetadata({ title: "Mkan", description: "Homes for rent in Kigali", locale: lang, path, noIndex: true });
  const l = langOf(lang);
  const d = await getDictionary(lang);
  const c = d.agent?.card as Record<string, unknown> | undefined;
  const price = home.priceMonth ? `${formatCurrency(home.priceMonth, lang, home.currency ?? "RWF")} ${(c?.perMonth as string) ?? "/ month"}` : null;
  return createMetadata({
    title: scrubTitle(home.title) || `K${home.id}`,
    // What WhatsApp shows under the link: the price, the place, the size.
    description: [price, placeOf(home, l), home.bedrooms != null ? fill((c?.beds as string) ?? "{n} bd", { n: home.bedrooms }) : null].filter(Boolean).join(" · "),
    locale: lang,
    path,
    image: coverPhoto(home) ?? undefined,
    // Indexed once it passes the trust gate (published); a draft lead stays out of search engines.
    noIndex: !home.isPublished || !!home.lostAt,
  });
}

export default async function BrokerHomePage({ params }: HomePageProps) {
  const { lang, ref } = await params;
  const id = homeIdOfRef(ref);
  if (!id) notFound();
  const home = await fetchHome(id);
  if (!home) notFound();
  // A host's published stay has its listing page; a broker's home lives here, published or not.
  if (!isBrokerHome(home)) {
    if (home.isPublished) permanentRedirect(listingPath(lang, home));
    notFound();
  }

  const l = langOf(lang);
  const t = COPY[l];
  const [d, sendMode] = await Promise.all([getDictionary(lang), brokerSendMode().catch(() => "off" as const)]);
  const c = d.agent?.card as Record<string, unknown> | undefined;
  const say = (key: string, fallback: string) => ((c?.[key] as string | undefined) ?? fallback);
  const lines = c?.lines as Record<string, string> | undefined;
  const status = c?.status as Record<string, string> | undefined;
  const source = c?.source as Record<string, string> | undefined;
  const currency = home.currency ?? "RWF";
  const money = (n: number) => formatCurrency(n, lang, currency);
  const num = (n: number) => n.toLocaleString(l === "ar" ? "ar" : l === "fr" ? "fr" : "en", { maximumFractionDigits: 1 });
  const ref_ = `K${home.id}`;
  const lost = !!home.lostAt;
  // A taken home leads somewhere: 2–3 like it that are still free, and the WhatsApp line (2026-11-22).
  const similar = lost ? await similarHomes(home).catch(() => []) : [];
  const trust = lost ? null : await trustFacts(home).catch(() => null);
  const trustCopy = c?.trust as Record<string, string> | undefined;
  const pc = c?.priceCheck as Record<string, string> | undefined;

  const cost = home.priceMonth
    ? longStayCost({
        rentPeriod: "MONTHLY",
        priceMonth: home.priceMonth,
        pricePerNight: null,
        monthlyDiscount: null,
        cleaningFee: null,
        terms: {
          depositMonths: home.depositMonths,
          commissionPct: home.commissionPct,
          noCommission: home.noCommission,
          viewingFee: home.viewingFee,
          waterIncluded: home.waterIncluded,
          electricityIncluded: home.electricityIncluded,
          owner: home.brokers.length > 0,
        },
      })
    : null;
  // The viewing fee is Mkan's, never the tenant's: the move-in total leaves it out (deal-pure.ts).
  const fee = cost?.lines.find((x) => x.key === "viewingFee")?.amount ?? 0;
  const shownLines = (cost?.lines ?? []).filter((x) => x.key !== "viewingFee");
  const noCommission = !!cost && !cost.lines.some((x) => x.key === "commission");
  const lineLabel = (x: CostLine) => {
    const key =
      x.key === "deposit"
        ? x.qty === 0 ? "depositNone" : x.qty === 0.5 ? "depositHalf" : x.qty === 1 ? "depositOne" : "deposit"
        : x.key === "commission" && x.qtyHigh != null
          ? "commissionRange"
          : x.key;
    return fill(lines?.[key] ?? key, { qty: x.qty != null ? num(x.qty) : "", qtyHigh: x.qtyHigh != null ? num(x.qtyHigh) : "" });
  };
  const range = (low: number, high: number) => (high !== low ? fill(say("range", "{low} – {high}"), { low: money(low), high: money(high) }) : money(low));
  const photos = home.photoUrls.slice(0, 8);
  // Photos made from the home's own video come first, the video below them (Abdout, 2026-12-18).
  const made = hasHomePhotos(home.photoUrls);
  // Written with the photos. A broker's own text can carry a number: anything that looks like a contact hides it.
  const about = made && home.description && redactPublic(home.description) === home.description ? home.description : null;
  const place = placeOf(home, l);
  const sp = d.rental?.searchPage as Record<string, string> | undefined;
  const count = (n: number, one: string, many: string) => `${formatNumber(n, lang)} ${sp?.[n === 1 ? one : many] ?? many}`;
  // A studio has none, and says so in its title.
  const size = [home.bedrooms ? count(home.bedrooms, "bedroom", "bedrooms") : null, home.bathrooms != null ? count(home.bathrooms, "bath", "baths") : null, fill(t.code, { ref: ref_ })].filter(Boolean).join(" · ");
  // A room in a shared house is never called an entire home.
  const kind = home.propertyType === "Rooms" ? null : sp?.entireHome;
  const name = scrubTitle(home.title) || ref_;
  const [viewing, ...viewingRest] = (trustCopy?.freeViewing ?? "Free viewing · someone from Mkan meets you · never pay before you see it").split(" · ");
  const askHref = continueOnWhatsApp(null, `${lost ? fill(t.takenWords, { ref: ref_ }) : fill(say("checkWords", "Check {ref} for me"), { ref: ref_ })} ${K_PAGE_MARK}`);
  const shareLabels = { share: t.share, copied: t.copied, short: t.shareShort };
  const photosFirst = made || (!home.videoUrl && photos.length > 0);

  return (
    <div className="mx-auto w-full max-w-lg lg:max-w-none">
      <div className="hidden lg:block">
        <ListingsHeader disableScrollExpand />
      </div>
      {/* One VIEW per visit (the TikTok funnel's first step on Mkan's side; leads count since 2026-11-07). */}
      <TrackView listingId={home.id} />
      <Signal kind="visit" place="k" />
      <main className="k-main relative w-full">
        {/* Over the photo. The word stays: a tenant who opened this from WhatsApp sees whose page it is. */}
        <div className="k-top">
          <Link href={`/${lang}/find`} aria-label={t.more} className="k-round" style={{ paddingInline: 14 }}>
            <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden />
            <span aria-hidden>Mkan</span>
          </Link>
          {!lost && <ShareHome as="round" lang={lang} code={ref_} labels={shareLabels} />}
        </div>

        {/* The raw stills of a video never stand beside it. */}
        {photosFirst ? (
          <HomeGallery photos={made ? home.photoUrls : photos} alt={name} labels={GALLERY_COPY[l]} className="k-media" />
        ) : (
          home.videoUrl && (
            <div className="k-media k-media-side">
              <VideoHero src={home.videoUrl} poster={home.videoPosterUrl} alt={`${t.video} ${ref_}`} labels={{ mute: t.mute, unmute: t.unmute }} className="k-hero" />
            </div>
          )
        )}

        <div className="k-sheet">
          <div className="k-title">
            <h1 dir="auto" className="k-h1">{name}</h1>
            {!lost && (
              <div className="hidden lg:block">
                <ShareHome as="text" lang={lang} code={ref_} labels={shareLabels} />
              </div>
            )}
          </div>
          <div className="k-facts">
            {place && <h2 className="k-where">{kind ? `${kind} ${place}` : place}</h2>}
            <p>{size}</p>
          </div>

          {/* What a tenant pays and the ask: a section on a phone, the sticky card from lg. */}
          <div className="k-card">
            {cost && (
              <p className="k-price">
                <span className="text-[22px] font-medium">{money(cost.headline)}</span> {say("perMonth", "/ month")}
              </p>
            )}

            {lost && (
              <section className="k-sec space-y-3">
                <p className="text-sm font-medium">
                  {t.taken} {similar.length > 0 && <span className="font-normal text-muted-foreground">{t.takenHint}</span>}
                </p>
                {similar.length > 0 && (
                  <ul className="space-y-2">
                    {similar.map((s) => (
                      <li key={s.id}>
                        <Link href={`/${lang}/k/K${s.id}`} className="flex gap-3 rounded-xl p-2 ring-1 ring-border transition-colors hover:bg-muted">
                          <span className="relative size-16 shrink-0 overflow-hidden rounded-lg bg-muted">
                            {coverPhoto(s) && <BlurImage src={coverPhoto(s)!} alt="" fill sizes="64px" className="object-cover" />}
                          </span>
                          <span className="min-w-0 text-sm">
                            <span dir="auto" className="block truncate font-medium">{scrubTitle(s.title) || `K${s.id}`}</span>
                            <span className="block text-muted-foreground">{s.priceMonth ? `${money(s.priceMonth)} ${say("perMonth", "/ month")}` : null}</span>
                            <span className="block truncate text-xs text-muted-foreground">{[placeOf(s as unknown as Home, l), s.bedrooms != null ? fill(say("beds", "{n} bd"), { n: s.bedrooms }) : null].filter(Boolean).join(" · ")}</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {cost && !lost && (
              <section className="k-sec k-sum">
                <h2>
                  {say("moveIn", "Estimated to move in")}
                  <span className="k-total">{range(cost.total - fee, cost.totalHigh - fee)}</span>
                </h2>
                <dl className="mt-3 space-y-2">
                  {shownLines.map((x) => (
                    <div key={x.key} className="flex justify-between gap-2">
                      <dt className="min-w-0">
                        {lineLabel(x)}
                        {x.source && <span className="ms-1.5 text-[11px] text-muted-foreground/80">· {source?.[x.source] ?? x.source}</span>}
                      </dt>
                      <dd className="shrink-0 tabular-nums">{x.status ? status?.[x.status] ?? x.status : x.amountHigh != null ? range(x.amount, x.amountHigh) : money(x.amount)}</dd>
                    </div>
                  ))}
                  {noCommission && (
                    <div className="flex justify-between gap-2">
                      <dt>{say("noCommission", "No broker commission")}</dt>
                      <dd className="shrink-0 tabular-nums">{money(0)}</dd>
                    </div>
                  )}
                </dl>
                <p className="k-note mt-3">{say("estimateNote", "Estimate. A broker or host confirms the final terms.")}</p>
              </section>
            )}

            <div className="mt-5">
              {/* On a phone the same button stands in the bar. */}
              <div className="hidden lg:block">
                <WhatsAppCta href={askHref} listingId={home.id} className="k-cta">
                  {lost ? t.ask : t.askShort}
                </WhatsAppCta>
              </div>
              {!lost && (
                <p className="k-note lg:mt-3 lg:text-center">
                  {/* "Asks the broker right away" is true only while broker sends are on for WhatsApp tenants. */}
                  {sendMode === "gated"
                    ? say("brokerAnswerHint", "Send the message that opens, and Mkan asks the broker right away. The answer comes to you on WhatsApp, and it's free.")
                    : say("brokerAnswerHintPerson", "Send the message that opens, and someone at Mkan checks with the broker. The answer comes to you on WhatsApp, and it's free.")}
                </p>
              )}
            </div>
          </div>

          <div className="k-rest">
            <section className="k-sec k-points">
              {trust?.checkedToday && (
                <div className="k-point">
                  <CalendarCheck strokeWidth={1.5} aria-hidden />
                  <h3 className="self-center text-[#008A05]">{trustCopy?.checkedToday ?? "Checked today"}</h3>
                </div>
              )}
              {trust && (
                <div className="k-point">
                  <CalendarCheck strokeWidth={1.5} aria-hidden />
                  <div>
                    <h3>{viewing}</h3>
                    <p>{viewingRest.join(" · ")}</p>
                  </div>
                </div>
              )}
              {trust?.price && (
                <div className="k-point">
                  <Tag strokeWidth={1.5} aria-hidden />
                  <div>
                    <h3>
                      {pc?.title ?? "Price check"}
                      {trust.price.verdict && !trust.price.tooGood && trust.price.n >= MIN_SAY_COMPS && <> · {pc?.[trust.price.verdict] ?? trust.price.verdict}</>}
                    </h3>
                    <p>
                      {trust.price.tooGood && trust.price.n >= MIN_SAY_COMPS
                        ? (pc?.tooGood ?? "Far below similar homes: ask the broker why")
                        : fill(trust.price.n >= MIN_SAY_COMPS ? (pc?.rangeN ?? "Similar homes nearby rent {range} ({n} homes)") : (pc?.rangeArea ?? "Homes like this in the area usually rent {range}"), {
                            range: `${money(trust.price.low)} – ${money(trust.price.high)}`,
                            n: trust.price.n,
                          })}
                    </p>
                  </div>
                </div>
              )}
              {place && (
                <div className="k-point">
                  <MapPin strokeWidth={1.5} aria-hidden />
                  <div>
                    <h3>{place}</h3>
                    <p>{t.approx}</p>
                  </div>
                </div>
              )}
            </section>

            {about && (
              <div lang="en" dir="auto" className="k-sec whitespace-pre-line text-start text-base leading-[22px]">
                {about}
              </div>
            )}
            {made && (
              <div className="k-sec">
                {home.videoUrl && (
                  <VideoHero src={home.videoUrl} poster={home.videoPosterUrl} alt={`${t.video} ${ref_}`} labels={{ mute: t.mute, unmute: t.unmute }} className="k-video" />
                )}
                <p className="k-note mt-3">{GALLERY_COPY[l].note}</p>
              </div>
            )}

            <div className="k-sec">
              {!lost && <ShareHome lang={lang} code={ref_} labels={shareLabels} />}
              <Link href={`/${lang}/find`} className="mt-3 flex w-full items-center justify-center rounded-full py-3 text-[15px] font-medium ring-1 ring-border transition-colors hover:bg-muted">
                {t.more}
              </Link>
            </div>
          </div>
        </div>

        {/* A phone keeps the price and the ask in reach the whole way down. */}
        <div className="k-bar">
          <p className="min-w-0">
            {lost ? (
              <span className="block text-sm font-medium">{t.taken}</span>
            ) : (
              cost && (
                <>
                  <span className="k-bar-price">{money(cost.headline)}</span>
                  <span className="k-bar-per">{say("perMonth", "/ month")}</span>
                </>
              )
            )}
          </p>
          <WhatsAppCta href={askHref} listingId={home.id} className="k-cta shrink-0">
            {t.askShort}
          </WhatsAppCta>
        </div>
      </main>
    </div>
  );
}
