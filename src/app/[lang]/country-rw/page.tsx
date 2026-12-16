import type { Locale } from "@/components/internationalization/config";
import type { Metadata } from "next";
import { HomePageBody, homeMetadata } from "../(home)/home-page";

// www.mkan.rw's home. Internal route: the proxy rewrites /<lang> to /<lang>/country-rw on the Rwanda host
// only (a direct hit is refused there). A path of its own keeps its ISR entry apart from Sudan's.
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
  return homeMetadata(lang, "RW");
}

export default async function HomePage({
  params,
}: {
  params: Promise<{ lang: Locale }>;
}) {
  const { lang } = await params;
  return <HomePageBody lang={lang} country="RW" />;
}
