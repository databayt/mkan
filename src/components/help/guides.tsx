"use client";

import Image from "next/image";
import Link from "next/link";
import { BookOpen, ChevronRight, Home, MessageCircle, Search, UserRound } from "lucide-react";

import { useDictionary } from "@/components/internationalization/dictionary-context";
import { useLocale } from "@/components/internationalization/use-locale";
import type { HelpTab } from "./tabs";

const PHOTO = "https://cdn.databayt.org/mkan/stock/";

export default function Guides({ tab }: { tab: HelpTab }) {
  const dict = useDictionary();
  const { locale } = useLocale();
  const t = dict?.help?.guides;
  const items = t?.items;
  const browseAll = t?.browseAll ?? "Browse all topics";

  const guides =
    tab === "guest"
      ? [
          { href: "/docs/guests", icon: BookOpen, image: "photo-1566073771259-6a8506099945.jpg", title: items?.gettingStarted ?? "Getting started on Mkan" },
          { href: "/search", icon: Search, image: "photo-1522708323590-d24dbb6b0267.jpg", title: items?.findingStay ?? "Finding a stay that's right for you" },
          { href: "/find", icon: MessageCircle, image: "photo-1560448204-e02f11c3d0e2.jpg", title: items?.askMkan ?? "Tell Mkan what you need" },
          { href: "/join", icon: UserRound, image: "photo-1556742049-0cfed4f6a45d.jpg", title: items?.settingUpAccount ?? "Setting up your Mkan account" },
        ]
      : [
          { href: "/host", icon: Home, image: "photo-1522708323590-d24dbb6b0267.jpg", title: items?.listHome ?? "List your home" },
          { href: "/docs/hosts", icon: BookOpen, image: "photo-1566073771259-6a8506099945.jpg", title: items?.hosting ?? "Hosting on Mkan" },
        ];

  const chevron = <ChevronRight size={16} className="rtl:rotate-180" aria-hidden />;

  return (
    <section className="help-section">
      <div className="help-head">
        <h2 className="help-h2">{t?.title ?? "Guides for getting started"}</h2>
        <Link href={`/${locale}/docs`} prefetch={false} className="help-browse">
          {browseAll}
          {chevron}
        </Link>
      </div>
      <div className="help-guides">
        {guides.map((g) => (
          <Link key={g.href} href={`/${locale}${g.href}`} prefetch={false} className="help-guide">
            <span className="help-guide-photo">
              <Image src={PHOTO + g.image} alt="" fill sizes="(min-width: 768px) 254px, 1px" className="object-cover" />
            </span>
            <g.icon size={22} strokeWidth={1.6} className="md:hidden" aria-hidden />
            <span className="help-guide-title">{g.title}</span>
            {chevron}
          </Link>
        ))}
        <Link href={`/${locale}/docs`} prefetch={false} className="help-guide help-guide-last">
          <span className="help-guide-title">{browseAll}</span>
          {chevron}
        </Link>
      </div>
    </section>
  );
}
