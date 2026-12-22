"use client";

import Link from "next/link";
import { PHASE1 } from "@/config/phase-flags";
import { ReportIssue } from "@/components/report-issue/mkan-report-issue";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import { useLocale } from "@/components/internationalization/use-locale";
import { localeConfig } from "@/components/internationalization/config";
import { useCountry } from "@/hooks/use-country";
import { CompanyLine } from "@/components/atom/company-line";
import { GlobeGlyph } from "@/components/template/header/menu-glyphs";
import LocaleCurrencyDialog from "@/components/template/search/locale-currency-dialog";

const TEXT = { fontSize: 14, lineHeight: "18px" } as const;

/** Only accounts that are ours and live. */
const SOCIAL = [
  {
    label: "Instagram", // i18n-exempt: brand name
    href: "https://www.instagram.com/mkan.sd",
    icon: (
      <svg viewBox="0 0 16 16" aria-hidden="true" style={{ display: "block", width: 16, height: 16, fill: "none", stroke: "currentColor", strokeWidth: 1.5 }}>
        <rect x="1" y="1" width="14" height="14" rx="4" />
        <circle cx="8" cy="8" r="3.25" />
        <circle cx="12" cy="4" r="0.9" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
  {
    label: "TikTok", // i18n-exempt: brand name
    href: "https://www.tiktok.com/@mkan.rw",
    icon: (
      <svg viewBox="0 0 16 16" aria-hidden="true" style={{ display: "block", width: 16, height: 16, fill: "none", stroke: "currentColor", strokeWidth: 2.2 }}>
        <path d="M9.3 1v9.7a3.2 3.2 0 1 1-3.2-3.2M9.3 1c.2 2.3 1.9 4 4.3 4.2" />
      </svg>
    ),
  },
] as const;

/** The site footer: three columns on Airbnb's grid (styles/home.css). Every link goes to a page that exists. */
export default function Footer() {
  const dict = useDictionary();
  const { locale } = useLocale();
  const currency = useCountry() === "RW" ? "RWF" : "SDG"; // i18n-exempt: ISO codes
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
        ...(PHASE1.showUnbuiltPrograms
          ? [
              { label: f.coHosts ?? "Find a co-host", href: "/co-hosts" },
              { label: f.referHost ?? "Refer a host", href: "/refer" },
            ]
          : []),
      ],
    },
    {
      title: dict.common?.brandName ?? "Mkan",
      links: [
        { label: f.todayHomes ?? "Today on Mkan", href: "/today" },
        ...(PHASE1.showUnbuiltPrograms ? [{ label: f.giftCards ?? "Gift cards", href: "/giftcards" }] : []),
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
          <div className="flex flex-col gap-[21px] md:flex-row-reverse md:items-center md:justify-between md:gap-4">
            <div className="flex flex-col gap-[16px] md:flex-row md:items-center md:gap-3">
              <div className="-ms-2 flex items-center gap-1 md:ms-0">
                {/* Every language the site offers is in this dialog: on a phone's home page it is the only switch. */}
                <LocaleCurrencyDialog>
                  <button type="button" className="flex h-[30px] items-center gap-2 rounded-xl px-2 hover:bg-[#ebebeb]" style={{ ...TEXT, fontWeight: 500 }}>
                    <GlobeGlyph size={16} />
                    {localeConfig[locale].nativeName}
                  </button>
                </LocaleCurrencyDialog>
                {/* Prices are always in the country's own money, so this is a fact, not a switch. */}
                <span className="px-2" style={{ fontWeight: 500 }}>{currency}</span>
              </div>
              <div className="flex items-center gap-6">
                {SOCIAL.map((x) => (
                  <a key={x.href} href={x.href} target="_blank" rel="noopener noreferrer" aria-label={x.label} className="block hover:opacity-70">
                    {x.icon}
                  </a>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-[5px] md:flex-row md:items-center md:gap-2">
              <span>{f.copyright ?? "© 2026 Mkan"}</span>
              <span aria-hidden className="hidden md:inline">·</span>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
                <Link href={`/${locale}/privacy`} prefetch={false} className="hover:underline" style={{ fontWeight: 400 }}>{f.privacy ?? "Privacy"}</Link>
                <span aria-hidden>·</span>
                <Link href={`/${locale}/terms`} prefetch={false} className="hover:underline" style={{ fontWeight: 400 }}>{f.terms ?? "Terms"}</Link>
                <span aria-hidden>·</span>
                <ReportIssue />
              </div>
            </div>
          </div>
          <CompanyLine className="mt-4" />
        </div>
      </div>
    </footer>
  );
}
