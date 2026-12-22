import { getDictionary } from "@/components/internationalization/dictionaries";
import { i18n, type Locale } from "@/components/internationalization/config";
import { NotFoundMessage } from "@/components/not-found-message";

export default async function NotFound() {
  const copy = Object.fromEntries(
    await Promise.all(
      (i18n.locales as readonly Locale[]).map(async (l) => {
        const { notFound, goHome } = (await getDictionary(l)).errors;
        return [l, { notFound, goHome }] as const;
      }),
    ),
  ) as Record<Locale, { notFound: string; goHome: string }>;
  return <NotFoundMessage copy={copy} />;
}
