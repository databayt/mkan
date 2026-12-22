import { Metadata } from "next";
import { createMetadata } from "@/lib/metadata";
import { getDictionary } from "@/components/internationalization/dictionaries";
import type { Locale } from "@/components/internationalization/config";
import { prerenderSafe } from "@/lib/prerender-safe";
import { rwandaAreaRents } from "@/lib/pricing/area-rents";
import BecomeAHostContent from "./content";

// Prerendered in every language, with the listed rents refreshed hourly.
// dynamic = "error" turns any accidental dynamic-API use into a build error
// instead of silently degrading the page back to per-request rendering.
export const revalidate = 3600;
export const dynamic = "error";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  const dict = await getDictionary(lang as Locale);
  return createMetadata({
    title: dict?.pages?.host?.metadata?.title ?? "Become a Host",
    description:
      dict?.pages?.host?.metadata?.description ??
      "Start hosting guests and earning income",
    locale: lang,
    path: "/host",
  });
}

export default async function BecomeAHostPage() {
  // The page is one file for both country sites; the browser shows the figures on the Rwanda one only.
  const rents = await prerenderSafe(rwandaAreaRents(), { all: {}, areas: [] });
  return <BecomeAHostContent rents={rents} />;
}
