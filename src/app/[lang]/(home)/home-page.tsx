import type { Locale } from "@/components/internationalization/config";
import type { Metadata } from "next";
import { homeRows } from "@/lib/home-rows";
import { createMetadata } from "@/lib/metadata";
import { JsonLd, organizationJsonLd, webSiteJsonLd } from "@/components/seo/json-ld";
import { rwLive, type Country } from "@/lib/country";
import HomeContent from "./home-content";
import { getDictionary } from "@/components/internationalization/dictionaries";
import { Signal } from "@/components/analytics/signal";
import { HOME_TOP_SOURCE } from "@/lib/analytics/source";
import { HomeAsk, TodayRow } from "@/components/today/today-strip";

// The home page of one country site (databayt/mkan#158). Sudan's route (`(home)/page.tsx`) and Rwanda's
// internal route (`country-rw/page.tsx`, which the proxy rewrites www.mkan.rw/<lang> to) both render this
// with their own country. The country comes from the ROUTE, never from headers()/cookies(): both routes
// are ISR (`dynamic = "error"`) and cached by path, so they must stay free of request data.

export async function homeMetadata(lang: Locale, country: Country): Promise<Metadata> {
  const d = await getDictionary(lang);
  return createMetadata({
    title: d.home?.metadata?.title ?? "Mkan - Rentals & Housing",
    description: d.home?.metadata?.description ?? "Discover the best properties and furnished apartments for rent",
    locale: lang,
    country,
  });
}

export async function HomePageBody({ lang, country }: { lang: Locale; country: Country }) {
  const d = await getDictionary(lang);
  const { rows, tabs, destinations } = await homeRows(lang, country, d);
  // Both are Kigali's (its homes and its chat): off the Sudan home once Rwanda has its own site.
  const kigaliStrip = country === "RW" || !rwLive();

  return (
    <>
      <Signal kind="visit" place="home" />
      <JsonLd data={organizationJsonLd(country)} />
      <JsonLd data={webSiteJsonLd(lang, country)} />
      {/* "Today on Mkan" and the two buttons: rendered here, on the server, and handed to the client page as nodes. */}
      <HomeContent rows={rows} tabs={tabs} destinations={destinations} today={kigaliStrip ? <TodayRow lang={lang} d={d} /> : null} ask={kigaliStrip ? <HomeAsk lang={lang} d={d} /> : null} askTop={kigaliStrip ? <HomeAsk lang={lang} d={d} marker={HOME_TOP_SOURCE} /> : null} />
    </>
  );
}
