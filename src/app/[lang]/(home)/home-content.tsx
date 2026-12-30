"use client";

import type { ReactNode } from "react";
import ListingsHeader from "@/components/listings/listings-header";
import MobileListingsHeader from "@/components/listings/mobile-listings-header";
import { DestinationsRow, HomeRow } from "@/components/site/home/home-row";
import { ContinueBand, ContinueRow, useContinueSearch } from "@/components/site/home/continue-search";
import { HomePlaces } from "@/components/site/home/home-places";
import { HomeBottomNav } from "@/components/site/home/home-bottom-nav";
import Footer from "@/components/site/footer";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import type { HomeDestination, HomePlaceTab, HomeRowData } from "@/lib/home-rows";

interface HomeContentProps {
  rows: HomeRowData[];
  tabs: HomePlaceTab[];
  /** Neighbourhoods with a photo of a home there (Rwanda); empty elsewhere. */
  destinations?: HomeDestination[];
  /** "Today on Mkan", server-rendered by the page. */
  today?: ReactNode;
  /** The two ways to reach us, under the last row. */
  ask?: ReactNode;
  /** The same two, marked apart, above the first row (inbound experiment E3, docs/demand.md). */
  askTop?: ReactNode;
}

/**
 * The home page (and the Homes tab): the same header and search as /listings, the visitor's last
 * search if there is one, then rows of homes by neighbourhood. Layout follows airbnb.com's home (styles/home.css holds the
 * measurements); the name, logo, homes and words are Mkan's.
 */
export default function HomeContent({ rows, tabs, destinations = [], today, ask, askTop }: HomeContentProps) {
  const dict = useDictionary();
  const search = useContinueSearch();
  return (
    <div className="min-h-screen bg-white">
      <h1 className="sr-only">{dict?.home?.metadata?.title ?? "Mkan - Rentals & Housing"}</h1>
      <div className="sticky top-0 z-50 hidden md:block">
        <ListingsHeader />
      </div>
      <MobileListingsHeader variant="home" />

      {search.phase !== "none" && <ContinueBand state={search} />}

      <main id="main-content" className={`home-gutter home-rows${search.phase !== "none" ? " home-rows-banded" : ""}`}>
        <ContinueRow state={search} />
        {askTop}
        <DestinationsRow places={destinations} />
        {rows.slice(0, 2).map((row, i) => (
          <HomeRow key={row.key} row={row} first={i === 0} />
        ))}
        {today}
        {rows.slice(2).map((row) => (
          <HomeRow key={row.key} row={row} />
        ))}
        {ask}
      </main>

      {tabs.length > 0 && <HomePlaces tabs={tabs} />}
      <Footer />
      <HomeBottomNav />
    </div>
  );
}
