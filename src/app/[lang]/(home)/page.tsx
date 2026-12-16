import type { Locale } from "@/components/internationalization/config";
import type { Metadata } from "next";
import { HomePageBody, homeMetadata } from "./home-page";

// ISR: prerender /en + /ar (params from the layout's generateStaticParams) and
// regenerate at most every 5 minutes — the same window as getHomeListings'
// unstable_cache. Serving the homepage from the CDN instead of per-request
// origin compute is the difference between ~100ms and ~500-1000ms TTFB.
export const revalidate = 300;
// Assert static: without this Next auto-classified the route dynamic (ƒ) and
// every visit paid origin compute. Nothing here may read cookies()/headers()/
// searchParams — the HTML is identical for every visitor (session, favorites,
// and ?category deep-links all resolve client-side). "error" (not
// "force-static") so a future dynamic-API regression fails the build loudly
// instead of silently un-caching the homepage.
export const dynamic = "error";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: Locale }>;
}): Promise<Metadata> {
  const { lang } = await params;
  return homeMetadata(lang, "SD");
}

export default async function HomePage({
  params,
}: {
  params: Promise<{ lang: Locale }>;
}) {
  const { lang } = await params;
  return <HomePageBody lang={lang} country="SD" />;
}
