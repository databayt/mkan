import Link from "next/link";
import ListingsHeader from "@/components/listings/listings-header";
import MobileListingsHeader from "@/components/listings/mobile-listings-header";
import Footer from "@/components/site/footer";
import { HomeRow } from "@/components/site/home/home-row";
import { HomeBottomNav } from "@/components/site/home/home-bottom-nav";
import { getDictionary } from "@/components/internationalization/dictionaries";
import type { Locale } from "@/components/internationalization/config";
import { homeRows, hotelRow } from "@/lib/home-rows";
import { requestCountry } from "@/lib/country-server";
import { createMetadata } from "@/lib/metadata";

type Category = "hotels" | "experiences" | "services";
interface Props {
  params: Promise<{ lang: Locale }>;
}

/** Metadata + page for a tab: its own items when there are some (hotels), else a short note and the two ways to list one; the homes we have follow. */
export function categoryPage(id: Category) {
  async function generateMetadata({ params }: Props) {
    const { lang } = await params;
    const d = await getDictionary(lang);
    return {
      ...createMetadata({ title: `${d.search?.[id] ?? id} | Mkan`, description: d.home?.category?.[`${id}Body`] ?? "", locale: lang }),
      robots: { index: false },
    };
  }

  async function Page({ params }: Props) {
    const { lang } = await params;
    const [d, country] = await Promise.all([getDictionary(lang), requestCountry()]);
    // Hotels is the one tab with real items so far; the others have none, and say so.
    const [{ rows }, own] = await Promise.all([homeRows(lang, country, d), id === "hotels" ? hotelRow(lang, country, d) : null]);
    const t = d.home?.category;
    const body = t?.[`${id}Body`];
    // The homes shown meanwhile never repeat a card the tab already shows.
    const shown = new Set(own?.cards.map((c) => c.id));
    const meanwhile = rows[0] && { ...rows[0], title: t?.meanwhile ?? "Homes you can rent now", cards: rows[0].cards.filter((c) => !shown.has(c.id)) };
    return (
      <div className="min-h-screen bg-white">
        <div className="sticky top-0 z-50 hidden md:block">
          <ListingsHeader />
        </div>
        <MobileListingsHeader variant="home" />
        <main id="main-content" className="home-gutter home-rows">
          {own ? (
            <>
              <h1 className="sr-only">{d.search?.[id] ?? id}</h1>
              <HomeRow row={own} first />
            </>
          ) : (
            <section className="flex flex-col items-start">
              <h1 className="home-row-title">{t?.[id]}</h1>
              <p className="mt-2 max-w-md" style={{ fontSize: 14, lineHeight: "20px", color: "#6c6c6c" }}>
                {body}
              </p>
              <div className="mt-4 flex flex-wrap gap-3" style={{ fontSize: 14, lineHeight: "18px", fontWeight: 500 }}>
                <Link href={`/${lang}/host`} className="rounded-lg bg-[#222222] px-5 py-3 text-white hover:bg-black">
                  {t?.list ?? "List yours"}
                </Link>
                <Link href={`/${lang}/find`} className="rounded-lg border border-[#222222] px-5 py-3 text-[#222222] hover:bg-[#f7f7f7]">
                  {t?.ask ?? "Tell Mkan what you need"}
                </Link>
              </div>
            </section>
          )}
          {meanwhile && meanwhile.cards.length > 0 && <HomeRow row={meanwhile} />}
        </main>
        <Footer />
        <HomeBottomNav />
      </div>
    );
  }
  return { generateMetadata, Page };
}
