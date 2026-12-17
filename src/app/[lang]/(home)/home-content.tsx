"use client";

import type { ReactNode } from "react";
import ListingsHeader from "@/components/listings/listings-header";
import MobileListingsHeader from "@/components/listings/mobile-listings-header";
import { HomeRow } from "@/components/site/home/home-row";
import { HomePlaces } from "@/components/site/home/home-places";
import { HomeBottomNav } from "@/components/site/home/home-bottom-nav";
import Footer from "@/components/site/footer";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import type { HomePlaceTab, HomeRowData } from "@/lib/home-rows";

interface HomeContentProps {
  rows: HomeRowData[];
  tabs: HomePlaceTab[];
  /** "Today on Mkan" and the two ways to reach us, server-rendered by the page. */
  strip?: ReactNode;
}

/**
 * The home page: the same header and search as /listings, then rows of homes by
 * neighbourhood. Layout follows airbnb.com's home (styles/home.css holds the
 * measurements); the name, logo, homes and words are Mkan's.
 */
export default function HomeContent({ rows, tabs, strip }: HomeContentProps) {
  const dict = useDictionary();
  return (
    <div className="min-h-screen bg-white">
      <h1 className="sr-only">{dict?.home?.metadata?.title ?? "Mkan - Rentals & Housing"}</h1>
      <div className="sticky top-0 z-50 hidden md:block">
        <ListingsHeader />
      </div>
      <MobileListingsHeader variant="home" />

      <main id="main-content" className="home-gutter home-rows">
        {rows.slice(0, 2).map((row, i) => (
          <HomeRow key={row.key} row={row} first={i === 0} />
        ))}
        {strip}
        {rows.slice(2).map((row) => (
          <HomeRow key={row.key} row={row} />
        ))}
      </main>

      {tabs.length > 0 && <HomePlaces tabs={tabs} />}
      <Footer />
      <HomeBottomNav />
    </div>
  );
}
