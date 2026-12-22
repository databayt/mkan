import Link from "next/link";
import type { Locale } from "@/components/internationalization/config";
import { getDictionary } from "@/components/internationalization/dictionaries";
import { SearchResults } from "@/components/listings/search-results";
import { localizeListings } from "@/components/translation/localize";
import { getTenantFavorites } from "@/lib/actions/user-actions";
import type { Listing } from "@/types/listing";

/**
 * The homes a tenant saved, on the same card as the search results: a broker's home shows its rent per
 * month and opens its own page. The heart on a card takes the home off the list.
 */
export default async function FavoritesContent({ lang }: { lang: string }) {
  const locale = lang as Locale;
  const dict = await getDictionary(locale);
  const t = dict.dashboard?.favorites;
  const homes = (await localizeListings((await getTenantFavorites()) as unknown as Record<string, unknown>[], locale)) as unknown as Listing[];

  return (
    <div className="wish">
      <h1 className="wish-h1">{dict.home?.nav?.wishlists ?? "Wishlists"}</h1>
      {homes.length === 0 ? (
        <div>
          <h2 className="wish-h2">{t?.noFavorites ?? "No favorites yet"}</h2>
          <p className="wish-p">{t?.noFavoritesMessage ?? "Start browsing properties to add favorites"}</p>
          <Link href={`/${lang}/search`} className="wish-cta">
            {dict.home?.nav?.startSearch ?? "Start your search"}
          </Link>
        </div>
      ) : (
        <SearchResults properties={homes} favoriteIds={homes.map((h) => h.id)} grid="search-grid wish-grid" />
      )}
    </div>
  );
}
