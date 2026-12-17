"use client";

import Link from "next/link";
import { ReportIssue } from "@/components/report-issue/mkan-report-issue";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import { useLocale, useSwitchLocaleHref } from "@/components/internationalization/use-locale";
import { localeConfig } from "@/components/internationalization/config";
import { useOfferedLocales } from "@/hooks/use-country";
import { CompanyLine } from "@/components/atom/company-line";
import { GlobeGlyph } from "@/components/template/header/menu-glyphs";

const TEXT = { fontSize: 14, lineHeight: "18px" } as const;

/** The site footer: three columns on Airbnb's grid (styles/home.css). Every link goes to a page that exists. */
export default function Footer() {
  const dict = useDictionary();
  const { locale } = useLocale();
  const locales = useOfferedLocales();
  const switchHref = useSwitchLocaleHref();
  const f = dict.siteFooter ?? ({} as Record<string, string>);

  const columns = [
    {
      title: f.support ?? "Support",
      links: [
        { label: f.helpCenter ?? "Help Center", href: "/help" },
        { label: f.find ?? "Tell Mkan what you need", href: "/find" },
        { label: f.accessibility ?? "Accessibility", href: "/accessibility" },
      ],
    },
    {
      title: f.hosting ?? "Hosting",
      links: [
        { label: f.becomeHost ?? "Become a host", href: "/host" },
        { label: f.coHosts ?? "Find a co-host", href: "/co-hosts" },
        { label: f.referHost ?? "Refer a host", href: "/refer" },
      ],
    },
    {
      title: dict.common?.brandName ?? "Mkan",
      links: [
        { label: f.todayHomes ?? "Today on Mkan", href: "/today" },
        { label: f.giftCards ?? "Gift cards", href: "/giftcards" },
        { label: f.docs ?? "Docs", href: "/docs" },
      ],
    },
  ];

  return (
    <footer className="home-footer relative z-10 bg-[#f7f7f7] text-[#222222]" style={TEXT}>
      <div className="home-gutter">
        <div className="home-footer-cols">
          {columns.map((c) => (
            <section key={c.title}>
              {/* Sizes are inline: typography.css sizes bare headings and links. */}
              <h3 style={{ ...TEXT, fontWeight: 500, letterSpacing: "normal" }}>{c.title}</h3>
              <ul className="mt-[17px] space-y-[18px]">
                {c.links.map((l) => (
                  <li key={l.href}>
                    <Link href={`/${locale}${l.href}`} prefetch={false} className="hover:underline" style={{ fontWeight: 400 }}>
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="mt-12 border-t border-[#dddddd] pt-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
              <span>{f.copyright ?? "© 2026 Mkan"}</span>
              <span aria-hidden>·</span>
              <Link href={`/${locale}/privacy`} prefetch={false} className="hover:underline" style={{ fontWeight: 400 }}>{f.privacy ?? "Privacy"}</Link>
              <span aria-hidden>·</span>
              <Link href={`/${locale}/terms`} prefetch={false} className="hover:underline" style={{ fontWeight: 400 }}>{f.terms ?? "Terms"}</Link>
              <span aria-hidden>·</span>
              <ReportIssue />
            </div>
            {/* Every language the site offers: on a phone's home page this is the only switch. */}
            <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <GlobeGlyph size={16} />
              {locales.map((l) => (
                <Link
                  key={l}
                  href={switchHref(l)}
                  prefetch={false}
                  lang={l}
                  aria-current={l === locale ? "true" : undefined}
                  className="hover:underline"
                  style={{ fontWeight: l === locale ? 600 : 400 }}
                >
                  {localeConfig[l].nativeName}
                </Link>
              ))}
            </span>
          </div>
          <CompanyLine className="mt-4" />
        </div>
      </div>
    </footer>
  );
}
