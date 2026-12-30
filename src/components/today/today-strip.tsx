import Link from "next/link";
import { homePath } from "@/components/agent/home-path";
import { fill } from "@/components/agent/format";
import { HomeRow } from "@/components/site/home/home-row";
import type { Dictionary } from "@/components/internationalization/dictionaries";
import type { Locale } from "@/components/internationalization/config";
import { formatCurrency } from "@/lib/i18n/formatters";
import { scrubTitle } from "@/lib/redact";
import { continueOnWhatsApp } from "@/components/agent/wa-link";
import { TODAY_MARK } from "@/components/agent/whatsapp-format";
import { TtCta } from "@/app/[lang]/tt/tt-cta";
import { loadLatest } from "./load";
import { markedLink } from "@/lib/analytics/source";

const MAX_HOMES = 14;
/** Two phone screens, over half a desktop one. Fewer reads as a broken row; the footer still links to /today. */
const MIN_HOMES = 4;

/**
 * "Today on Mkan" on the homepage (2026-11-15): the latest day's posted homes, drawn as one more row of
 * the page (2026-12-22, databayt/mkan#160). One cached read (the homepage is ISR, 5 minutes).
 */
export async function TodayRow({ lang, d }: { lang: Locale; d: Dictionary }) {
  const latest = await loadLatest();
  const t = d.today;
  const perMonth = d.agent?.card?.perMonth ?? "/ month";
  const homes = (latest?.homes ?? []).filter((h) => h.photo).slice(0, MAX_HOMES);
  if (!latest || homes.length < MIN_HOMES) return null;
  return (
    <HomeRow
      row={{
        key: "today",
        title: latest.isToday ? t?.stripTitle ?? "Today on Mkan" : t?.stripLatest ?? "Latest homes on Mkan",
        href: `/${lang}/today`,
        cards: homes.map((h) => ({
          id: String(h.id),
          href: homePath(lang, h.id),
          image: h.photo ?? undefined,
          title:
            [h.place[lang], h.bedrooms != null ? fill(d.agent?.card?.beds ?? "{n} bd", { n: h.bedrooms }) : null].filter(Boolean).join(" · ") ||
            scrubTitle(h.title) ||
            h.ref,
          price: `${formatCurrency(h.priceMonth, lang, h.currency)} ${perMonth}`,
          isGuestFavorite: false,
        })),
      }}
    />
  );
}

/**
 * The two ways to reach us: "Tell Mkan what you need" → /find, and WhatsApp. Not on airbnb.com; Kigali renters
 * reach the chat here. Under the last row the WhatsApp message is tagged `today`. With `marker` (the pair at
 * the top of the page, E3) both links carry that `?s=` marker instead.
 */
export function HomeAsk({ lang, d, marker }: { lang: Locale; d: Dictionary; marker?: string }) {
  const t = d.today;
  // Never the `today` tag beside a marker: it would win over it (whatsapp-format.ts refSourceOf).
  const whatsapp = continueOnWhatsApp(null, `${t?.generalMessage ?? "Hi Mkan, I'm looking for a home in Kigali."} ${marker ? `s:${marker}` : TODAY_MARK}`);
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Link href={marker ? markedLink(`/${lang}/find`, marker) : `/${lang}/find`} prefetch={false} className="flex flex-1 items-center justify-center rounded-full bg-foreground py-3 text-[15px] font-medium text-background">
        {t?.ctaFind ?? "Tell Mkan what you need"}
      </Link>
      <TtCta href={whatsapp} place="home" className="flex-1 border border-foreground/20 bg-transparent py-3 text-[15px] !text-foreground">
        {t?.ctaWhatsApp ?? "Chat on WhatsApp"}
      </TtCta>
    </div>
  );
}
