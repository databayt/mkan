"use client";

import React, { useState, useEffect, useRef } from "react";
import { Phone } from "lucide-react";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import { trackEvent } from "@/lib/analytics/beacon";

/** The sections the bar can jump to; the room page lists only those it actually renders. */
export type StickyTab = "photos" | "amenities" | "reviews" | "location";

interface StickyListingHeaderProps {
  /** Tabs to show, in order. A section the page does not render has no tab. */
  tabs: StickyTab[];
  ownerPhone?: string;
  /** Attributes a header call tap to the listing. */
  listingId: number;
  reserveElement?: React.RefObject<HTMLDivElement | null>;
  onCallButtonMerge?: (isMerged: boolean) => void;
}

export default function StickyListingHeader({
  tabs: tabIds,
  ownerPhone = "+249915494649",
  listingId,
  reserveElement,
  onCallButtonMerge,
}: StickyListingHeaderProps) {
  const dict = useDictionary();
  const [isHeaderVisible, setIsHeaderVisible] = useState(false);
  const [showCallButton, setShowCallButton] = useState(false);
  const [callButtonOpacity, setCallButtonOpacity] = useState(0);
  const [activeTab, setActiveTab] = useState<string>(tabIds[0] ?? "photos");
  const headerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleScroll = () => {
      const scrollY = window.scrollY;

      // Header appears after gallery is out of view (~650px, just a bit delayed)
      const headerThreshold = 650;
      setIsHeaderVisible(scrollY > headerThreshold);

      // The active tab is the last section whose top has passed under the bar.
      const line = (headerRef.current?.offsetHeight || 80) + 24;
      let current: string = tabIds[0] ?? "photos";
      for (const id of tabIds) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= line) current = id;
      }
      setActiveTab(current);

      // Call button only appears when reserve card is EXTREMELY close to header
      if (reserveElement?.current) {
        const reserveRect = reserveElement.current.getBoundingClientRect();
        const headerHeight = headerRef.current?.offsetHeight || 80;

        // Button only starts merging when card is within 50px of header (very last moment)
        const mergeStartDistance = 50;
        if (reserveRect.top < headerHeight + mergeStartDistance) {
          setShowCallButton(true);

          // Opacity increases only in the last 50px before reaching header
          const distance = Math.max(0, reserveRect.top - headerHeight);
          const opacity = Math.max(0, 1 - distance / mergeStartDistance);
          setCallButtonOpacity(opacity);
        } else {
          setShowCallButton(false);
          setCallButtonOpacity(0);
        }
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [reserveElement, tabIds]);

  // Notify parent when call button merges to header
  useEffect(() => {
    onCallButtonMerge?.(showCallButton);
  }, [showCallButton, onCallButtonMerge]);

  const labels: Record<StickyTab, string> = {
    photos: dict?.property?.tabs?.photos ?? "Photos",
    amenities: dict?.property?.tabs?.amenities ?? "Amenities",
    reviews: dict?.property?.tabs?.reviews ?? "Reviews",
    location: dict?.property?.tabs?.location ?? "Location",
  };
  const tabs = tabIds.map((id) => ({ id, label: labels[id] }));

  // The sections carry .room-anchor (scroll-margin for this bar), so the browser stops below it.
  const goTo = (id: string) => {
    setActiveTab(id);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <>
      {/* Sticky header with tabs + call button (merges later) */}
      {isHeaderVisible && (
        <div
          ref={headerRef}
          className="fixed inset-x-0 top-0 z-40 bg-white"
          style={{
            boxShadow: "rgba(0, 0, 0, 0.1) 0px 1px 0px",
          }}
        >
          <div className="mx-auto max-w-[1120px] px-6 lg:px-8">
            <div className="flex h-16 items-center justify-between gap-4 lg:h-20 lg:gap-8">
              {/* Left: Navigation tabs (always visible) */}
              <div className="flex flex-1 items-center gap-4 overflow-x-auto lg:gap-8">
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => goTo(tab.id)}
                    className={`relative whitespace-nowrap border-b-2 px-0 py-3 text-xs font-medium transition-colors duration-200 lg:py-4 lg:text-sm ${
                      activeTab === tab.id
                        ? "border-[#222222] text-[#222222]"
                        : "border-transparent text-[#6A6A6A] hover:text-[#222222]"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Right: Call button appears when reserve card merges — single press dials directly */}
              {showCallButton && (
                <a
                  href={`tel:${ownerPhone}`}
                  onClick={() => trackEvent(listingId, "CONTACT_PHONE_CLICK")}
                  className="flex-shrink-0 inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#E61E4D] via-[#E31C5F] to-[#D70466] px-4 py-2.5 text-sm font-medium text-white transition-all duration-200 hover:shadow-lg active:scale-95"
                  style={{
                    opacity: callButtonOpacity,
                  }}
                  title={`${dict?.property?.contactHost?.call ?? "Call"} ${ownerPhone}`}
                >
                  <Phone className="h-4 w-4 flex-shrink-0" />
                  <span>{dict?.property?.contactHost?.call ?? "Call"}</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
