import Link from "next/link";
import ListingsHeader from "@/components/listings/listings-header";
import MobileListingsHeader from "@/components/listings/mobile-listings-header";
import Footer from "@/components/site/footer";
import { HomeRow } from "@/components/site/home/home-row";
import { HomeBottomNav } from "@/components/site/home/home-bottom-nav";
import { TabIcon } from "@/components/template/search/tab-icon";
import { getDictionary } from "@/components/internationalization/dictionaries";
import type { Locale } from "@/components/internationalization/config";
import { homeRows } from "@/lib/home-rows";
import { requestCountry } from "@/lib/country-server";
import { createMetadata } from "@/lib/metadata";

type Category = "hotels" | "experiences" | "services";
interface Props {
  params: Promise<{ lang: Locale }>;
}

/** Metadata + page for a tab with nothing listed yet: says so, asks for the first one, shows the homes we have. */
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
    const { rows } = await homeRows(lang, country, d);
    const t = d.home?.category;
    const body = t?.[`${id}Body`];
    return (
      <div className="min-h-screen bg-white">
        <div className="sticky top-0 z-50 hidden md:block">
          <ListingsHeader />
        </div>
        <MobileListingsHeader variant="home" />
        <main id="main-content" className="home-gutter home-rows">
          <section className="flex flex-col items-center py-8 text-center">
            <TabIcon id={id} active size={96} />
            <h1 className="mt-4 text-[#222222]" style={{ fontSize: 26, lineHeight: "32px", fontWeight: 600, letterSpacing: "normal" }}>
              {t?.[id]}
            </h1>
            <p className="mt-2 max-w-md" style={{ fontSize: 16, color: "#6c6c6c" }}>
              {body}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3" style={{ fontSize: 16, lineHeight: "20px", fontWeight: 500 }}>
              <Link href={`/${lang}/host`} className="rounded-lg bg-[#222222] px-6 py-3.5 text-white hover:bg-black">
                {t?.list ?? "List yours"}
              </Link>
              <Link href={`/${lang}/find`} className="rounded-lg border border-[#222222] px-6 py-3.5 text-[#222222] hover:bg-[#f7f7f7]">
                {t?.ask ?? "Tell Mkan what you need"}
              </Link>
            </div>
          </section>
          {rows[0] && <HomeRow row={{ ...rows[0], title: t?.meanwhile ?? "Homes you can rent now" }} />}
        </main>
        <Footer />
        <HomeBottomNav />
      </div>
    );
  }
  return { generateMetadata, Page };
}
