"use client";

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence, LayoutGroup } from 'framer-motion';
import { useLocale } from '@/components/internationalization/use-locale';
import { useDictionary } from '@/components/internationalization/use-dictionary';
import ListingsHeader from '@/components/listings/listings-header';
import { FilterChips, SearchFilterBar } from '@/components/listings/search-filter-bar';
import { SearchFilters } from '@/components/listings/search-filters';
import { useSearch } from '@/components/listings/search-provider';
import VerticalSearch from '@/components/template/search/vertical-search';
import { formatNumber } from '@/lib/i18n/formatters';
import type { Country } from '@/lib/country';

const BAR_H = 82;
// Mobile sheet choreography — gentle spring on the way down, feather-landing
// ease curve on the way up, with the panel dissolving into the header bar as
// it lands so the unmount never pops. Mirrored in search-filters.tsx so the
// search and filter sheets breathe identically.
const SHEET_OPEN = {
  type: "spring" as const,
  stiffness: 240,
  damping: 28,
  mass: 1,
} as const;
const SHEET_CLOSE = { duration: 0.38, ease: [0.32, 0.72, 0, 1] as const };

interface SearchHeaderProps {
  /** The search on screen; an empty part falls back to "Anywhere", "Any week", "Add guests". */
  values: { location?: string; dates?: string; guests?: string };
  country: Country;
}

/** From 768px the site header with the filter row under it; on a phone Airbnb's own results bar. */
const SearchHeader = ({ values, country }: SearchHeaderProps) => {
  const { locale } = useLocale();
  const dict = useDictionary();
  const { total } = useSearch();
  const sp = dict.rental?.searchPage as Record<string, string> | undefined;

  const [isOpen, setIsOpen] = useState(false);
  const [sheetH, setSheetH] = useState(0);
  const [scrolled, setScrolled] = useState(false);

  const openSheet = useCallback(() => {
    setSheetH(Math.round(window.innerHeight * 0.92));
    setIsOpen(true);
  }, []);
  const closeSheet = useCallback(() => setIsOpen(false), []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 80);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      document.removeEventListener("keydown", onKey);
    };
  }, [isOpen]);

  return (
    <LayoutGroup>
      <div className="sticky top-0 z-50 hidden md:block">
        <ListingsHeader search={{ values, row: <SearchFilterBar country={country} /> }} />
      </div>

      {/* The box keeps the full height, so the page never jumps when the chips fold away. */}
      <div className="search-bar-box md:hidden">
        <header className="search-bar" data-scrolled={scrolled || undefined}>
          <div className="search-bar-top">
            <Link href={`/${locale}`} aria-label={sp?.back ?? "Back"} className="grid size-10 shrink-0 place-items-center rounded-full text-[#222222]">
              <svg viewBox="0 0 32 32" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={3} aria-hidden className="rtl:rotate-180">
                <path d="M4 16h26M15 28 3.7 16.7a1 1 0 0 1 0-1.4L15 4" />
              </svg>
            </Link>
            <button type="button" onClick={openSheet} className="search-bar-pill" aria-label={dict?.search?.openSearch ?? "Open search"}>
              <span className="max-w-full truncate">{values.location ?? dict?.search?.anywhere ?? "Anywhere"}</span>
              <span className="max-w-full truncate" style={{ fontSize: 12, color: "#6c6c6c" }}>
                {values.dates ?? dict?.search?.anyWeek ?? "Any week"} · {values.guests ?? dict?.search?.addGuests ?? "Add guests"}
              </span>
            </button>
            <SearchFilters />
          </div>
          <div className="search-bar-row">
            {scrolled ? (
              <div className="search-bar-note">
                {formatNumber(total, locale)} {total === 1 ? sp?.home ?? "home" : sp?.homes ?? "homes"}
              </div>
            ) : (
              <div className="search-chips no-scrollbar">
                <FilterChips country={country} />
              </div>
            )}
          </div>
        </header>
      </div>

      {/* ── Sheet — the command expands top-down into one continuous panel ── */}
      <AnimatePresence>
        {isOpen && (
          <React.Fragment>
            {/* Scrim — fades over the FULL close travel (not shorter), so the
                room never brightens while the sheet is still tucking away. */}
            <motion.div
              key="scrim"
              className="fixed inset-0 z-[60] bg-black/40 md:hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.4, ease: "easeOut" } }}
              transition={{ duration: 0.35, ease: "easeOut" }}
              onClick={closeSheet}
              aria-hidden="true"
            />

            {/* Panel — anchored to the top: breathes open from BAR_H down to
                92vh on a gentle spring, and lands back on a feather ease while
                dissolving into the (identical-height) header bar beneath it. */}
            <motion.div
              key="panel"
              className="fixed inset-x-0 top-0 z-[61] md:hidden overflow-hidden rounded-b-[28px] bg-white shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
              initial={{ height: BAR_H, opacity: 0 }}
              animate={{
                height: sheetH,
                opacity: 1,
                transition: {
                  height: SHEET_OPEN,
                  opacity: { duration: 0.16, ease: "easeOut" },
                },
              }}
              exit={{
                height: BAR_H,
                opacity: 0,
                transition: {
                  height: SHEET_CLOSE,
                  opacity: { duration: 0.14, delay: 0.26, ease: "easeIn" },
                },
              }}
              role="dialog"
              aria-modal="true"
            >
              {/* Mobile home-page search flow, opened straight on the Where step.
                  Content fades in a beat behind the expanding panel. */}
              <motion.div
                className="h-full"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.06, duration: 0.3, ease: "easeOut" }}
              >
                <VerticalSearch
                  variant="sheet"
                  initialField="location"
                  onSearch={closeSheet}
                />
              </motion.div>

              {/* Bottom grabber — replaces the close icon. Centered so it never
                  overlaps the bottom-end Search button; tap (or pull intent) to
                  dismiss. */}
              <button
                type="button"
                onClick={closeSheet}
                aria-label={dict?.common?.a11y?.close ?? "Close"}
                className="absolute bottom-0 left-1/2 z-40 flex h-12 w-20 -translate-x-1/2 items-end justify-center pb-3"
              >
                <span className="h-1 w-9 rounded-full bg-gray-300" />
              </button>
            </motion.div>
          </React.Fragment>
        )}
      </AnimatePresence>
    </LayoutGroup>
  );
};

export default SearchHeader;
