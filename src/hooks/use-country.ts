"use client";

import { useSyncExternalStore } from "react";
import { i18n } from "@/components/internationalization/config";
import { COUNTRIES, SD_LEGACY_LOCALES, countryOfHost, type Country } from "@/lib/country";

const subscribe = () => () => {};

/**
 * The country site the visitor is on, from the hostname (databayt/mkan#158). The server snapshot is
 * Sudan, so hydration always matches the HTML the server sent; on the Rwanda host React re-renders once
 * after hydrating, and until then the pre-paint `data-country` attribute on <html> (set in the [lang]
 * layout) lets CSS hide `[data-sd-only]` blocks so nothing Sudan-only flashes.
 */
export function useCountry(): Country {
  return useSyncExternalStore(
    subscribe,
    () => countryOfHost(window.location.host),
    () => "SD",
  );
}

/** MKAN_RW_LIVE, as the [lang] layout stamped it on <html data-rw-live>. */
function useRwLive(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => document.documentElement.dataset.rwLive === "1",
    () => false,
  );
}

/**
 * The languages the language switcher lists: the country's own on the Rwanda host; on the Sudan host
 * ar and en once the switch is on, and until then the three it has always had (never fr).
 */
export function useOfferedLocales(): readonly (typeof i18n.locales)[number][] {
  const country = useCountry();
  const live = useRwLive();
  const offered: readonly string[] =
    country === "RW" ? COUNTRIES.RW.locales : live ? COUNTRIES.SD.locales : SD_LEGACY_LOCALES;
  return offered.filter((l): l is (typeof i18n.locales)[number] => (i18n.locales as readonly string[]).includes(l));
}
