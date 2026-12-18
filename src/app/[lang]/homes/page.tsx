import type { Metadata } from "next";
import HomeContent from "../(home)/home-content";
import { homeMetadata } from "../(home)/home-page";
import { getDictionary } from "@/components/internationalization/dictionaries";
import type { Locale } from "@/components/internationalization/config";
import { homeRows } from "@/lib/home-rows";
import { requestCountry } from "@/lib/country-server";

interface Props {
  params: Promise<{ lang: Locale }>;
}

// The Homes tab: the home page's rows (and its "Continue your search"), for the country of the request.
// Not static like the home page, since it reads the Host; its canonical address is the home page.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  return homeMetadata(lang, await requestCountry());
}

export default async function HomesPage({ params }: Props) {
  const { lang } = await params;
  const [d, country] = await Promise.all([getDictionary(lang), requestCountry()]);
  const { rows, tabs, destinations } = await homeRows(lang, country, d);
  return <HomeContent rows={rows} tabs={tabs} destinations={destinations} />;
}
