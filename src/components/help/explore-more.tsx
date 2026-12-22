"use client";

import Image from "next/image";
import Link from "next/link";

import { cdn } from "@/lib/cdn";
import { MKAN_WA_NUMBER } from "@/components/agent/wa-link";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import { useLocale } from "@/components/internationalization/use-locale";

export default function ExploreMore() {
  const dict = useDictionary();
  const { locale } = useLocale();
  const t = dict?.help?.exploreMore;

  const cards = [
    { href: "/terms", image: "assets/help-one.png", title: t?.terms?.title ?? "Terms of service", body: t?.terms?.description ?? "The rules for using Mkan." },
    { href: "/privacy", image: "assets/help-two.png", title: t?.privacy?.title ?? "Your privacy", body: t?.privacy?.description ?? "What we collect and how we use it." },
  ];

  return (
    <section className="help-explore">
      <h2 className="help-explore-title">{t?.title ?? "Explore more"}</h2>
      <div className="help-explore-grid">
        <div className="help-cards">
          {cards.map((c) => (
            <Link key={c.href} href={`/${locale}${c.href}`} prefetch={false} className="help-card">
              <div className="help-card-photo">
                <Image src={cdn.product(c.image)} alt="" fill sizes="(min-width: 768px) 358px, 96px" className="object-cover" />
              </div>
              <div className="help-card-body">
                <strong>{c.title}</strong>
                <span>{c.body}</span>
              </div>
            </Link>
          ))}
        </div>
        <div className="help-contact">
          <h2 className="help-h2-small">{t?.contact?.title ?? "Need to get in touch?"}</h2>
          <p>{t?.contact?.description ?? "Message Mkan on WhatsApp."}</p>
          <a href={`https://wa.me/${MKAN_WA_NUMBER}`} target="_blank" rel="noopener noreferrer" className="help-contact-button">
            {t?.contact?.button ?? "Contact us"}
          </a>
          <p className="help-feedback">
            {t?.contact?.feedbackPrefix ?? "You can also"}{" "}
            {/* Opens the footer's report panel: a second one would open twice. */}
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("open-report-issue"))}>
              {t?.contact?.feedbackLink ?? "give us feedback."}
            </button>
          </p>
        </div>
      </div>
    </section>
  );
}
