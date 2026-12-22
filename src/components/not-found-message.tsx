"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { i18n, localeConfig, type Locale } from "@/components/internationalization/config";

/**
 * The "not found" message in the language of the address. Next.js gives a not-found page no params, so the
 * language can only be read from the path, here.
 */
export function NotFoundMessage({ copy }: { copy: Record<Locale, { notFound: string; goHome: string }> }) {
  const first = usePathname()?.split("/")[1] as Locale | undefined;
  const lang = first && (i18n.locales as readonly string[]).includes(first) ? first : (i18n.defaultLocale as Locale);
  return (
    <div lang={lang} dir={localeConfig[lang].dir} className="flex min-h-screen items-center justify-center bg-background">
      <div className="text-center">
        <h1 className="text-4xl font-bold text-foreground">404</h1>
        <p className="mt-2 text-muted-foreground">{copy[lang].notFound}</p>
        <Link href={`/${lang}`} className="mt-4 inline-block rounded-md bg-primary px-4 py-2 text-primary-foreground hover:bg-primary/90">
          {copy[lang].goHome}
        </Link>
      </div>
    </div>
  );
}
