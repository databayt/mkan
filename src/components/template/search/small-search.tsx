"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import { type SearchSegment } from "@/hooks/useSearchHeaderStore";
import { useActiveTab } from "@/hooks/use-active-tab";
import { SearchGlyph } from "@/components/template/header/menu-glyphs";
import { TabIcon } from "./tab-icon";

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
  /** The results page asks for a week, as on airbnb.com; the home page for any time. */
  dated?: boolean;
}

type Seg = "where" | "when" | "who";

export default function SmallSearch({
  onExpand,
  searchValues,
  ctaLayoutId,
  compact = false,
  withIcon = false,
  dated = false,
}: SmallSearchProps) {
  const activeTab = useActiveTab();
  const dict = useDictionary();
  const [hovered, setHovered] = useState<Seg | null>(null);

  const expand = (segment?: SearchSegment) => onExpand?.(segment);

  // A divider is hidden whenever one of its two neighbouring segments is
  // hovered, so the grey hover pill reads as a single continuous shape
  // instead of being bisected by a hairline — Airbnb's seam behaviour.
  const dividerHidden = (left: Seg, right: Seg) =>
    hovered === left || hovered === right;

  const segClass = `rounded-[100px] ${compact ? "px-3" : withIcon ? "search-small-seg" : "px-4"} py-2 text-start transition-colors duration-200 hover:bg-[#EBEBEB]`;

  return (
    <div
      className={`inline-flex items-center rounded-[100px] border border-[#DDDDDD] bg-white py-1.5 pe-1.5 ps-2 search-pill-small transition-shadow duration-200 cursor-pointer ${withIcon ? "search-small" : ""}`}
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
        <span className="search-small-icon -my-2 ms-0.5 grid size-12 shrink-0 place-items-center">
          {/* "All" searches homes, so its pill shows the house, as on airbnb.com. */}
          <TabIcon id={activeTab === "all" ? "homes" : activeTab} active size={40} />
        </span>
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
        <span className="block truncate text-[14px] leading-[18px] font-[500] text-[#222222]" style={{ maxWidth: 220 }}>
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
          {searchValues?.dates || (withIcon && !dated ? dict.search?.anytime ?? "Anytime" : dict.search?.anyWeek ?? "Any week")}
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
            className="ms-1 flex h-8 w-8 items-center justify-center rounded-full bg-[#DA1249] text-white transition-colors hover:bg-[#C20F40]"
          >
            <SearchGlyph size={12} />
          </motion.button>
        ) : (
          <Button
            size="icon"
            className={`search-cta ms-1 h-8 w-8 rounded-[100px] text-white bg-[#DA1249] hover:bg-[#C20F40]`}
            onClick={(e) => {
              e.stopPropagation();
              expand("location");
            }}
            aria-label={dict?.search?.searchButton ?? "Search"}
          >
            <SearchGlyph size={12} />
          </Button>
        )}
      </div>
    </div>
  );
}
