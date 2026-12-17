"use client";

import { useState } from "react";
import Image from "next/image";
import { Search } from "lucide-react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import useSearchHeaderStore, { type SearchSegment } from "@/hooks/useSearchHeaderStore";
import { cdn } from "@/lib/cdn";

interface SmallSearchProps {
  // Receives the big-search dropdown the clicked facet maps to, so the parent
  // can open the big search with that panel already active. Undefined when the
  // pill is clicked on its body (parent defaults to "location").
  onExpand?: (segment?: SearchSegment) => void;
  searchValues?: {
    location?: string;
    dates?: string;
    guests?: string;
  };
  // When set, the red search circle becomes a Framer shared-layout element with
  // this id so it can morph into a matching element elsewhere (the /listings
  // mobile sheet's Search button). Undefined everywhere else → plain button, so
  // /search + the desktop header are unaffected.
  ctaLayoutId?: string;
  // Slightly tighter segment padding so the pill leaves room for the filter
  // button beside it on narrow screens. Only the /search mobile header passes
  // this; the desktop collapsed-header pill keeps the full-size spacing.
  compact?: boolean;
  /** The home and /listings header: the active tab's icon leads the pill, as on airbnb.com. */
  withIcon?: boolean;
}

type Seg = "where" | "when" | "who";

export default function SmallSearch({
  onExpand,
  searchValues,
  ctaLayoutId,
  compact = false,
  withIcon = false,
}: SmallSearchProps) {
  const activeTab = useSearchHeaderStore((s) => s.activeTab);
  const dict = useDictionary();
  const [hovered, setHovered] = useState<Seg | null>(null);

  const expand = (segment?: SearchSegment) => onExpand?.(segment);

  // A divider is hidden whenever one of its two neighbouring segments is
  // hovered, so the grey hover pill reads as a single continuous shape
  // instead of being bisected by a hairline — Airbnb's seam behaviour.
  const dividerHidden = (left: Seg, right: Seg) =>
    hovered === left || hovered === right;

  const segClass = `rounded-[100px] ${compact ? "px-3" : withIcon ? "px-3.5" : "px-4"} py-2 text-start transition-colors duration-200 hover:bg-[#EBEBEB]`;

  return (
    <div
      className="inline-flex items-center rounded-[100px] border border-[#DDDDDD] bg-white py-1.5 pe-1.5 ps-2 search-pill-small transition-shadow duration-200 cursor-pointer"
      onClick={() => expand("location")}
      role="button"
      tabIndex={0}
      aria-label={dict?.search?.openSearch ?? "Open search"}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          expand("location");
        }
      }}
    >
      {withIcon && (
        <Image src={cdn.vendor("airbnb", `${activeTab}.png`)} alt="" width={48} height={43} className="-my-2 ms-0.5 -me-2 h-12 w-12 object-contain" />
      )}
      {/* Anywhere */}
      <button
        type="button"
        className={segClass}
        aria-label={dict?.search?.searchLocation ?? "Search location"}
        onMouseEnter={() => setHovered("where")}
        onMouseLeave={() => setHovered(null)}
        onClick={(e) => {
          e.stopPropagation();
          expand("location");
        }}
      >
        <span className="block whitespace-nowrap text-[14px] leading-[18px] font-[500] text-[#222222]">
          {searchValues?.location || (dict.search?.anywhere ?? "Anywhere")}
        </span>
      </button>

      <span
        className={`h-6 w-px bg-[#DDDDDD] transition-opacity duration-200 ${
          dividerHidden("where", "when") ? "opacity-0" : "opacity-100"
        }`}
      />

      {/* Any week */}
      <button
        type="button"
        className={segClass}
        aria-label={dict?.search?.selectDates ?? "Select dates"}
        onMouseEnter={() => setHovered("when")}
        onMouseLeave={() => setHovered(null)}
        onClick={(e) => {
          e.stopPropagation();
          expand("dates");
        }}
      >
        <span className="block whitespace-nowrap text-[14px] leading-[18px] font-[500] text-[#222222]">
          {searchValues?.dates || (withIcon ? dict.search?.anytime ?? "Anytime" : dict.search?.anyWeek ?? "Any week")}
        </span>
      </button>

      <span
        className={`h-6 w-px bg-[#DDDDDD] transition-opacity duration-200 ${
          dividerHidden("when", "who") ? "opacity-0" : "opacity-100"
        }`}
      />

      {/* Guests + search button */}
      <div className={`flex items-center ${withIcon ? "" : "ps-1"}`}>
        <button
          type="button"
          className={segClass}
          aria-label={dict?.search?.addGuests ?? "Add guests"}
          onMouseEnter={() => setHovered("who")}
          onMouseLeave={() => setHovered(null)}
          onClick={(e) => {
            e.stopPropagation();
            expand("guests");
          }}
        >
          <span className="block whitespace-nowrap text-[14px] leading-[18px] font-[500]" style={{ color: withIcon ? "#222222" : "#6a6a6a" }}>
            {searchValues?.guests || (withIcon ? dict.search?.addGuests ?? "Add guests" : dict.search?.guestsLabel ?? "Guests")}
          </span>
        </button>

        {ctaLayoutId ? (
          // Shared-layout twin of the /listings sheet's Search button — Framer
          // morphs this circle into that pill (and back) via the matching id.
          <motion.button
            layoutId={ctaLayoutId}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              expand("location");
            }}
            aria-label={dict?.search?.searchButton ?? "Search"}
            className="ms-1 flex h-8 w-8 items-center justify-center rounded-full bg-[#FF385C] text-white transition-colors hover:bg-[#E31C5F]"
          >
            <Search className="h-[16px] w-[16px]" />
          </motion.button>
        ) : (
          <Button
            size="icon"
            className={`ms-1 h-8 w-8 rounded-[100px] text-white ${withIcon ? "bg-[#DA1249] hover:bg-[#C20F40]" : "bg-[#FF385C] hover:bg-[#E31C5F]"}`}
            onClick={(e) => {
              e.stopPropagation();
              expand("location");
            }}
            aria-label={dict?.search?.searchButton ?? "Search"}
          >
            <Search className="h-[16px] w-[16px]" />
          </Button>
        )}
      </div>
    </div>
  );
}
