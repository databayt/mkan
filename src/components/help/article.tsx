"use client";

import Link from "next/link";

import { useDictionary } from "@/components/internationalization/dictionary-context";
import { useLocale } from "@/components/internationalization/use-locale";
import type { HelpTab } from "./tabs";

// Every article points at the page that does the thing it names.
const ARTICLES = {
  guest: [
    { key: "findHome", href: "/search" },
    { key: "contactHost", href: "/docs/guests" },
    { key: "tellMkan", href: "/find" },
    { key: "yourTrips", href: "/tenants/trips" },
    { key: "terms", href: "/terms" },
    { key: "accessibility", href: "/accessibility" },
  ],
  host: [
    { key: "howListed", href: "/docs/hosts" },
    { key: "listHome", href: "/host" },
    { key: "editListing", href: "/hosting/listings" },
    { key: "calendar", href: "/hosting/calendar" },
    { key: "messages", href: "/hosting/messages" },
  ],
} as const;

export default function Article({ tab, query }: { tab: HelpTab; query: string }) {
  const dict = useDictionary();
  const { locale } = useLocale();
  const t = dict?.help?.article;
  const items = (t?.items ?? {}) as Record<string, { title: string; description: string }>;
  const needle = query.trim().toLocaleLowerCase(locale);

  // A search looks through both roles' articles, whichever tab is open.
  const pool = needle ? [...ARTICLES.guest, ...ARTICLES.host] : ARTICLES[tab];
  const shown = pool.filter((a) => {
    const copy = items[a.key];
    return copy && `${copy.title} ${copy.description}`.toLocaleLowerCase(locale).includes(needle);
  });

  return (
    <section id="help-articles" className="help-section">
      <h2 className="help-h2-small">{t?.title ?? "Top articles"}</h2>
      {shown.length === 0 ? (
        <p role="status" style={{ marginTop: 24, color: "#6c6c6c" }}>
          {t?.noResults ?? "No articles match your search."}
        </p>
      ) : (
        <div className="help-articles">
          {shown.map((a) => (
            <div key={a.key} className="help-article">
              <Link href={`/${locale}${a.href}`} prefetch={false}>
                {items[a.key]?.title}
              </Link>
              <p>{items[a.key]?.description}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
