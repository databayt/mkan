import Link from "next/link";
import { BlurImage } from "@/components/atom/blur-image";
import { PropertyImageFallback } from "@/components/atom/property-image-fallback";
import { fill } from "@/components/agent/format";
import { pagePhotos } from "@/lib/home-photos";
import { scrubTitle } from "@/lib/redact";
import { placeOf, type PageLang, type SimilarHome } from "./data";

interface Props {
  homes: SimilarHome[];
  lang: string;
  pageLang: PageLang;
  price: (n: number) => string;
  beds: string;
}

const facts = (s: SimilarHome, l: PageLang, beds: string) => [placeOf(s, l), s.bedrooms != null ? fill(beds, { n: s.bedrooms }) : null].filter(Boolean).join(" · ");

/** The rows a taken home offers in its card. */
export function SimilarRows({ homes, lang, pageLang, price, beds }: Props) {
  return (
    <ul className="space-y-2">
      {homes.map((s) => {
        const cover = pagePhotos(s)[0];
        return (
          <li key={s.id}>
            <Link href={`/${lang}/k/K${s.id}`} className="flex gap-3 rounded-xl p-2 ring-1 ring-border transition-colors hover:bg-muted">
              <span className="relative size-16 shrink-0 overflow-hidden rounded-lg bg-muted">
                {cover && <BlurImage src={cover} alt="" fill sizes="64px" className="object-cover" />}
              </span>
              <span className="min-w-0 text-sm">
                <span dir="auto" className="block truncate font-medium">{scrubTitle(s.title) || `K${s.id}`}</span>
                <span className="block text-muted-foreground">{s.priceMonth ? price(s.priceMonth) : null}</span>
                <span className="block truncate text-xs text-muted-foreground">{facts(s, pageLang, beds)}</span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** The closing strip: square cards, a swipe on a phone, six across from lg. */
export function NearbyStrip({ homes, lang, pageLang, price, beds }: Props) {
  return (
    <ul className="k-nearby no-scrollbar">
      {homes.map((s) => {
        const cover = pagePhotos(s)[0];
        return (
          <li key={s.id}>
            <Link href={`/${lang}/k/K${s.id}`} className="group block">
              <span className="relative block aspect-square overflow-hidden rounded-xl bg-muted">
                {cover ? (
                  <BlurImage src={cover} alt="" fill sizes="(min-width: 1024px) 180px, 150px" className="object-cover" />
                ) : (
                  <PropertyImageFallback />
                )}
              </span>
              <span dir="auto" className="mt-2 block truncate text-sm font-medium">{scrubTitle(s.title) || `K${s.id}`}</span>
              <span className="block truncate text-sm">{s.priceMonth ? price(s.priceMonth) : null}</span>
              <span className="block truncate text-xs text-[#6c6c6c]">{facts(s, pageLang, beds)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
