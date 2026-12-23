import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ArrowLeft, CalendarCheck, MapPin, Tag } from "lucide-react";
import { createMetadata } from "@/lib/metadata";
import { getDictionary } from "@/components/internationalization/dictionaries";
import type { Locale } from "@/components/internationalization/config";
import { BlurImage } from "@/components/atom/blur-image";
import { MkanLogo } from "@/components/atom/mkan-logo";
import { formatCurrency, formatNumber } from "@/lib/i18n/formatters";
import { listingPath } from "@/lib/listing-code";
import { longStayCost, type CostLine } from "@/components/agent/cost";
import { fill } from "@/components/agent/format";
import ListingsHeader from "@/components/listings/listings-header";
import ReportListingLink from "@/components/listings/report-listing";
import Review from "@/components/listings/review";
import { homeIdOfRef } from "@/components/agent/home-path";
import { continueOnWhatsApp } from "@/components/agent/wa-link";
import { brokerSendMode } from "@/components/agent/broker-sends";
import { K_PAGE_MARK } from "@/components/agent/whatsapp-format";
import { hasHomePhotos, pagePhotos } from "@/lib/home-photos";
import { redactPublic, scrubTitle } from "@/lib/redact";
import { MIN_SAY_COMPS } from "@/lib/pricing/price-say-pure";
import { Signal } from "@/components/analytics/signal";
import TrackView from "@/components/analytics/track-view";
import { WhatsAppCta } from "./whatsapp-cta";
import { ShareHome } from "./share-home";
import { HomeGallery } from "./home-gallery";
import { GALLERY_COPY } from "./home-gallery-copy";
import { K_COPY } from "./copy";
import { fetchHome, isBrokerHome, placeOf, similarHomes, trustFacts, type PageLang } from "./data";
import { aboutText, amenityKeys, approxPoint, bedroomPhotos } from "./k-pure";
import { About, Offers, ReportRow, SaveHome } from "./islands";
import { AreaMap } from "./area-map";
import { NearbyStrip, SimilarRows } from "./similar-list";

/**
 * Mkan's own page for a broker home — /en/k/K5808 (Abdout, 2026-11-01). Every link a tenant
 * can follow to a broker's home comes here instead of the broker's ad, whose caption carries the
 * broker's phone: the home's photos, facts and move-in cost, and "check it's free" on Mkan's
 * WhatsApp line, which opens that home by its code. Never the broker's handle, ad or number.
 * Section for section Airbnb's room page (mkan#180), pictures only, never a video; a section with no real data
 * is left out, except reviews, which says there are none yet.
 * Out of search engines until the trust gate publishes it (listing-gate-pure.ts, 2026-11-15); a published
 * broker home stays here too — /listings/<code> sends it back, since that page is built for nightly stays.
 */

interface HomePageProps {
  params: Promise<{ lang: Locale; ref: string }>;
}

const langOf = (lang: string): PageLang => (lang === "ar" || lang === "rw" || lang === "fr" ? lang : "en");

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
    image: pagePhotos(home)[0],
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
  const t = K_COPY[l];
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
  // More homes close the page; a taken home also offers three of them up top (2026-11-22).
  const similar = await similarHomes(home).catch(() => []);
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
  const photos = pagePhotos(home);
  const made = hasHomePhotos(photos);
  // A broker's own text can carry a number: anything that looks like a contact hides it.
  const about = home.description && redactPublic(home.description) === home.description ? aboutText(home.description) : null;
  const place = placeOf(home, l);
  const sp = d.rental?.searchPage as Record<string, string> | undefined;
  const count = (n: number, one: string, many: string) => `${formatNumber(n, lang)} ${sp?.[n === 1 ? one : many] ?? many}`;
  // A studio has none, and says so in its title.
  const size = [home.bedrooms ? count(home.bedrooms, "bedroom", "bedrooms") : null, home.bathrooms != null ? count(home.bathrooms, "bath", "baths") : null, fill(t.code, { ref: ref_ })].filter(Boolean).join(" · ");
  // A room in a shared house is never called an entire home.
  const kind = home.propertyType === "Rooms" ? null : sp?.entireHome;
  const name = scrubTitle(home.title) || ref_;
  const claims = (trustCopy?.freeViewing ?? "Free viewing · someone from Mkan meets you · never pay before you see it").split(" · ");
  const [viewing, ...viewingRest] = claims;
  // A taken home offers no viewing: the logo and the headings stay, the promises go.
  const offered = lost ? [] : claims;
  const askHref = continueOnWhatsApp(null, `${lost ? fill(t.takenWords, { ref: ref_ }) : fill(say("checkWords", "Check {ref} for me"), { ref: ref_ })} ${K_PAGE_MARK}`);
  const shareLabels = { share: t.share, copied: t.copied, short: t.shareShort };
  const saveLabel = d.rental?.listing?.save ?? "Save";
  const reportLabel = d.rental?.listing?.reportListing?.link ?? "Report this listing";
  const monthly = (n: number) => `${money(n)} ${say("perMonth", "/ month")}`;
  const amenityLabels = d.rental?.property?.amenities as Record<string, string> | undefined;
  const reasons = c?.reasons as Record<string, string> | undefined;
  const offers = amenityKeys(home).map((key) => ({
    key,
    label: key === "Furnished" ? (reasons?.furnished ?? key) : key === "Unfurnished" ? (reasons?.unfurnished ?? key) : (amenityLabels?.[key] ?? key),
  }));
  const beds = bedroomPhotos(photos, home.bedrooms);
  // Only the rounded point goes to the browser.
  const point = approxPoint(home.location);
  const lineValue = (x: CostLine) => (x.status ? (status?.[x.status] ?? x.status) : x.amountHigh != null ? range(x.amount, x.amountHigh) : money(x.amount));
  const total = cost && !lost ? range(cost.total - fee, cost.totalHigh - fee) : null;
  const hint = !lost && (
    /* "Asks the broker right away" is true only while broker sends are on for WhatsApp tenants. */
    sendMode === "gated"
      ? say("brokerAnswerHint", "Send the message that opens, and Mkan asks the broker right away. The answer comes to you on WhatsApp, and it's free.")
      : say("brokerAnswerHintPerson", "Send the message that opens, and someone at Mkan checks with the broker. The answer comes to you on WhatsApp, and it's free.")
  );
  const actions = (as: "text" | "round") =>
    !lost && (
      <>
        <ShareHome as={as} lang={lang} code={ref_} labels={shareLabels} />
        <SaveHome as={as} id={home.id} label={saveLabel} />
      </>
    );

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
          <div className="flex gap-2">{actions("round")}</div>
        </div>

        <HomeGallery photos={photos} alt={name} labels={GALLERY_COPY[l]} actions={actions("text")} className="k-media" />

        <div className="k-sheet">
          <div className="k-title" data-k="title">
            <h1 dir="auto" className="k-h1">{name}</h1>
            <div className="room-acts max-lg:hidden">{actions("text")}</div>
          </div>
          <div className="k-facts" data-k="overview">
            {place && <h2 className="k-where">{kind ? `${kind} ${place}` : place}</h2>}
            <p>{size}</p>
          </div>

          {/* The booking card: the sticky column from lg. A phone keeps price and ask in its bar, and reads the
              move-in terms under "Things to know"; only a taken home's notice shows here. */}
          <div className={`k-card ${lost ? "" : "max-lg:hidden"}`}>
            {/* The column spans the text rows, so the card inside it lets go before the reviews. */}
            <div className="k-stick">
              <div className="k-box" data-k="card">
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
                    {similar.length > 0 && <SimilarRows homes={similar.slice(0, 3)} lang={lang} pageLang={l} price={monthly} beds={say("beds", "{n} bd")} />}
                  </section>
                )}

                {cost && !lost && (
                  <section className="k-sec k-sum">
                    <h2>
                      {say("moveIn", "Estimated to move in")}
                      <span className="k-total">{total}</span>
                    </h2>
                    <dl className="mt-3 space-y-2">
                      {shownLines.map((x) => (
                        <div key={x.key} className="flex justify-between gap-2">
                          <dt className="min-w-0">
                            {lineLabel(x)}
                            {x.source && <span className="ms-1.5 text-[11px] text-muted-foreground/80">· {source?.[x.source] ?? x.source}</span>}
                          </dt>
                          <dd className="shrink-0 tabular-nums">{lineValue(x)}</dd>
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

                <div className="mt-5 max-lg:hidden">
                  <WhatsAppCta href={askHref} listingId={home.id} className="k-cta">
                    {lost ? t.ask : t.askShort}
                  </WhatsAppCta>
                  {hint && <p className="k-note mt-3 text-center">{hint}</p>}
                </div>
              </div>
              <div className="max-lg:hidden">
                <ReportListingLink code={ref_} />
              </div>
            </div>
          </div>

          <div className="k-rest">
            <section className="k-s k-s-left k-points" data-k="highlights">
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
              <div className="k-point">
                <span className="self-center"><MkanLogo nameClassName="sr-only" /></span>
                <div>
                  <h3>{t.hostedBy}</h3>
                  {offered[1] && <p>{offered[1]}</p>}
                </div>
              </div>
            </section>

            {about && (
              <section className="k-s k-s-left" data-k="description">
                <About text={about} more={t.showMore} less={t.showLess} />
              </section>
            )}

            {beds.length > 0 && (
              <section className="k-s k-s-wide" data-k="sleep">
                <h2 className="k-h2">{t.sleep}</h2>
                <ul className="k-beds no-scrollbar">
                  {beds.map((src) => (
                    <li key={src}>
                      <span className="relative block aspect-[3/2] overflow-hidden rounded-xl bg-muted">
                        <BlurImage src={src} alt="" fill sizes="(min-width: 1024px) 318px, 163px" className="object-cover" />
                      </span>
                      <h3 className="mt-4 text-base font-medium">{GALLERY_COPY[l].rooms.bedroom}</h3>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {offers.length > 0 && (
              <section className="k-s k-s-wide" data-k="amenities">
                <h2 className="k-h2">{t.offers}</h2>
                <Offers items={offers} all={fill(t.showAll, { n: offers.length })} less={t.showLess} />
              </section>
            )}

            {made && <p className="k-note k-s k-s-left">{GALLERY_COPY[l].note}</p>}
          </div>

          {/* Full width from here. A phone reads the map before the reviews, as Airbnb's does. */}
          <div className="k-full">
            <div className="order-2 lg:order-1" data-k="reviews">
              {(home.numberOfReviews ?? 0) > 0 ? (
                <Review listingId={home.id} lang={lang} />
              ) : (
                <section className="k-s k-s-wide">
                  <h2 className="k-h2">{t.noReviews}</h2>
                </section>
              )}
            </div>

            {point && (
              <section className="k-s k-s-wide order-1 lg:order-2" data-k="map">
                <h2 className="k-h2">{t.where}</h2>
                {place && <p className="mb-6 text-base leading-5">{place} · {t.approx}</p>}
                <AreaMap {...point} label={t.approx} />
              </section>
            )}

            <section className="k-s k-s-wide order-3" data-k="host">
              <h2 className="k-h2">{t.meetHost}</h2>
              <div className="k-host">
                <div className="k-hostcard">
                  <MkanLogo />
                </div>
                {offered.length > 0 && (
                  <ul className="space-y-2 text-base leading-6">
                    {offered.map((x) => (
                      <li key={x} className="first-letter:uppercase">{x}</li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            {!lost && (
              <section className="k-s k-s-wide order-4" data-k="things">
                <h2 className="k-h2">{t.things}</h2>
                <div className="k-things">
                  {cost && !lost && (
                    <>
                      <div>
                        <h3>{t.movingIn}</h3>
                        <ul>
                          <li>{say("moveIn", "Estimated to move in")}: {total}</li>
                          {shownLines.filter((x) => !x.status).map((x) => (
                            <li key={x.key}>
                              {lineLabel(x)}: {lineValue(x)}
                              {x.source && <> · {source?.[x.source] ?? x.source}</>}
                            </li>
                          ))}
                          {noCommission && <li>{say("noCommission", "No broker commission")}</li>}
                          <li>{say("estimateNote", "Estimate. A broker or host confirms the final terms.")}</li>
                        </ul>
                      </div>
                      <div>
                        <h3>{t.bills}</h3>
                        <ul>
                          {shownLines.filter((x) => x.status).map((x) => (
                            <li key={x.key}>{lineLabel(x)}: {lineValue(x)}</li>
                          ))}
                        </ul>
                      </div>
                    </>
                  )}
                  <div>
                    <h3>{t.viewing}</h3>
                    <ul>
                      {offered.map((x) => (
                        <li key={x} className="first-letter:uppercase">{x}</li>
                      ))}
                    </ul>
                  </div>
                </div>
                {hint && <p className="k-note mt-6 lg:hidden">{hint}</p>}
              </section>
            )}

            <div className="k-s order-5 lg:hidden" data-k="report">
              <ReportRow code={ref_} label={reportLabel} />
            </div>

            <section className="k-s k-s-wide order-6" data-k="nearby">
              {similar.length > 0 && (
                <>
                  <h2 className="k-h2">{t.nearby}</h2>
                  <NearbyStrip homes={similar} lang={lang} pageLang={l} price={monthly} beds={say("beds", "{n} bd")} />
                </>
              )}
              <Link href={`/${lang}/find`} className={`k-more ${similar.length > 0 ? "mt-6" : ""}`}>
                {t.more}
              </Link>
            </section>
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
