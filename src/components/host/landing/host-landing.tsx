"use client";

import "./host-landing.css";

import Image from "next/image";
import Link from "next/link";
import { ChevronDown, Home, Search, SlidersHorizontal } from "lucide-react";
import { MKAN_WA_NUMBER } from "@/components/agent/wa-link";
import { MkanLogo } from "@/components/atom/mkan-logo";
import Footer from "@/components/site/footer";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import { useLocale } from "@/components/internationalization/use-locale";
import { useCountry } from "@/hooks/use-country";
import type { AreaRents } from "@/lib/pricing/area-rents-pure";
import { RentEstimate } from "./rent-estimate";

const PHOTO = "https://cdn.databayt.org/mkan/stock/";

/**
 * "Become a host" for someone who is not signed in, on the layout of Airbnb's host page (2026-12-22).
 * The listing form takes a price per night in Sudanese pounds only, so in Rwanda, where homes rent by
 * the month, every button opens Mkan's WhatsApp line instead.
 */
export function HostLanding({ rents }: { rents: AreaRents }) {
  const { locale } = useLocale();
  const country = useCountry();
  const t = useDictionary().hostLanding;
  const rwanda = country === "RW";

  const whatsapp = `https://wa.me/${MKAN_WA_NUMBER}?text=${encodeURIComponent(t?.whatsappText ?? "")}`;
  const start = (className: string) =>
    rwanda ? (
      <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={className}>
        {t?.getStarted}
      </a>
    ) : (
      <Link href={`/${locale}/host/overview`} prefetch={false} className={className}>
        {t?.getStarted}
      </Link>
    );

  const reasons = [
    { icon: Home, title: t?.reasons?.easy?.title, body: rwanda ? t?.reasons?.easy?.bodyWhatsapp : t?.reasons?.easy?.body },
    { icon: SlidersHorizontal, title: t?.reasons?.control?.title, body: t?.reasons?.control?.body },
    { icon: Search, title: t?.reasons?.found?.title, body: t?.reasons?.found?.body },
  ];
  const looks = [
    { image: "photo-1522708323590-d24dbb6b0267.jpg", ...t?.looks?.page },
    { image: "photo-1560448204-e02f11c3d0e2.jpg", ...t?.looks?.search },
  ];
  const questions = [
    { q: t?.faq?.start?.q, a: rwanda ? t?.faq?.start?.aWhatsapp : t?.faq?.start?.a },
    { q: t?.faq?.edit?.q, a: t?.faq?.edit?.a },
    { q: t?.faq?.already?.q, a: t?.faq?.already?.a },
    ...(rwanda ? [{ q: t?.faq?.rents?.q, a: t?.faq?.rents?.a }] : []),
  ];

  return (
    <div className="hl">
      <header className="hl-bar">
        <Link href={`/${locale}`} aria-label={t?.home}>
          <MkanLogo />
        </Link>
        {start("hl-cta hl-bar-cta")}
      </header>

      <main>
        {rwanda && rents.all[2] ? (
          <RentEstimate rents={rents} />
        ) : (
          <section className="hl-hero">
            <div className="hl-hero-text">
              <h1 className="hl-h1">{t?.title}</h1>
              <p className="hl-lead">{t?.lead}</p>
            </div>
            <div className="hl-hero-side">
              <Image src={`${PHOTO}photo-1522708323590-d24dbb6b0267.jpg`} alt="" fill priority sizes="(min-width: 768px) 631px, 100vw" className="object-cover" />
            </div>
          </section>
        )}

        <section className="hl-talk">
          <div>
            <h2>{t?.talk?.title}</h2>
            <p>{t?.talk?.body}</p>
          </div>
          <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="hl-dark">
            {t?.talk?.button}
          </a>
        </section>

        <section className="hl-section">
          <h2 className="hl-h2">{t?.reasons?.title}</h2>
          <ul className="hl-reasons">
            {reasons.map((r) => (
              <li key={r.title}>
                <span className="hl-icon">
                  <r.icon aria-hidden strokeWidth={1.5} />
                </span>
                <div>
                  <h3>{r.title}</h3>
                  <p>{r.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="hl-section">
          <h2 className="hl-h2">{t?.looks?.title}</h2>
          <div className="hl-looks">
            {looks.map((l) => (
              <figure key={l.image}>
                <div>
                  <Image src={PHOTO + l.image} alt="" fill sizes="(min-width: 768px) 400px, 100vw" className="object-cover" />
                </div>
                <figcaption>
                  <b>{l.title}</b>
                  <span>{l.body}</span>
                </figcaption>
              </figure>
            ))}
          </div>
        </section>

        <section className="hl-section hl-faq">
          <h2 className="hl-h2">{t?.faq?.title}</h2>
          {questions.map((x) => (
            <details key={x.q}>
              <summary>
                {x.q}
                <ChevronDown aria-hidden />
              </summary>
              <p>{x.a}</p>
            </details>
          ))}
          <div className="hl-more">
            <h3>{t?.faq?.moreTitle}</h3>
            <p>{t?.faq?.moreBody}</p>
            <Link href={`/${locale}/docs/hosts`} prefetch={false} className="hl-dark">
              {t?.faq?.moreButton}
            </Link>
          </div>
        </section>
      </main>

      <div className="hl-foot" data-book-bar>
        {start("hl-cta")}
      </div>
      <Footer />
    </div>
  );
}
