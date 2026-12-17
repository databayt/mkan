"use client";

import { type ReactNode } from "react";
import { AirbnbHomepage } from "@/components/site/airbnb-homepage";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import type { Listing } from "@/types/listing";
import type { Country } from "@/lib/country";

interface HomeContentProps {
  listings: Listing[];
  locale: string;
  /** Kept for the server route contract (home-page.tsx); the clone is the page now. */
  strip?: ReactNode;
  country?: Country;
}

export default function HomeContent(props: HomeContentProps) {
  const dict = useDictionary();
  // The listing query is still fetched by the server route (home-page.tsx);
  // the Airbnb clone replaced the hero, filter and carousel sections, so the
  // client no longer consumes the listings here.
  void props;

  return (
    <div className="min-h-screen">
      <h1 className="sr-only">
        {dict?.home?.metadata?.title ?? "Mkan - Rentals & Housing"}
      </h1>
      <AirbnbHomepage />
    </div>
  );
}