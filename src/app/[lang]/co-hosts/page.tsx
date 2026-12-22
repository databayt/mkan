import { Metadata } from "next";
import { notFound } from "next/navigation";
import { PHASE1 } from "@/config/phase-flags";
import { createMetadata } from "@/lib/metadata";
import CoHostsContent from "./content";

// Static prose/marketing shells — prerender both locales, refresh hourly.
// dynamic = "error" turns any accidental dynamic-API use into a build error
// instead of silently degrading the page back to per-request rendering.
export const revalidate = 3600;
export const dynamic = "error";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  if (!PHASE1.showUnbuiltPrograms) return {}; // the 404 must not carry this page's title
  const { lang } = await params;
  return createMetadata({
    title: "Find a co-host",
    description: "Find a trusted co-host near you to help manage your place.",
    locale: lang,
    path: "/co-hosts",
  });
}

export default function CoHostsPage() {
  if (!PHASE1.showUnbuiltPrograms) notFound();
  return <CoHostsContent />;
}
