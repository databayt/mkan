import type { Locale } from "@/components/internationalization/config";
import type { Metadata } from "next";
import { SearchPageBody, searchMetadata } from "../../search/search-page";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: Locale }>;
}): Promise<Metadata> {
  const { lang } = await params;
  return searchMetadata(lang, "RW");
}

// www.mkan.rw/<lang>/search (internal route: the proxy rewrites to it on the Rwanda host only).
// ISR: the initial (anonymous) render is cached; client-side map/filter
// searches run through the server action and are not part of this cache.
export const revalidate = 300;

export default async function SearchPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: Locale }>
  searchParams?: Promise<{
    location?: string
    checkIn?: string
    checkOut?: string
    guests?: string
    lat?: string
    lng?: string
  }>
}) {
  const { lang } = await params;
  return <SearchPageBody lang={lang} country="RW" searchParams={searchParams} />;
}
