"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { animate, motion, motionValue } from "framer-motion";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import { useLocale } from "@/components/internationalization/use-locale";
import useSearchHeaderStore, { type SearchTab } from "@/hooks/useSearchHeaderStore";
import { TAB_PATH, useActiveTab } from "@/hooks/use-active-tab";
import { TabIcon } from "./tab-icon";

export const SEARCH_TABS: SearchTab[] = ["all", "homes", "hotels", "experiences", "services"];

export function useTabLabels(): Record<SearchTab, string> {
  const s = useDictionary().search;
  return {
    all: s?.all ?? "All",
    homes: s?.homes ?? "Homes",
    hotels: s?.hotels ?? "Hotels",
    experiences: s?.experiences ?? "Experiences",
    services: s?.services ?? "Services",
  };
}

/** From 1440px: icon centre and label start inside each tab, measured on airbnb.com. */
const INSET: Record<SearchTab, [number, number]> = {
  all: [18, 44],
  homes: [23, 57],
  hotels: [18, 46],
  experiences: [18, 44],
  services: [20, 50],
};

// The line's travel, fitted to Airbnb's frames: 31% at 42ms after it starts, 93% at 175ms, no bounce.
const LINE_SPRING = { type: "spring" as const, stiffness: 625, damping: 50, mass: 1 };

// The line outlives the page, so it keeps sliding while the next page's header mounts.
const lineX = motionValue(0);
const lineWidth = motionValue(0);
let lineAt: { tab: SearchTab; x: number; width: number } | null = null;

/** The icons pop in once per visit, not on every page. */
let popped = false;

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** The category tabs: each is a page. A tap moves the line and turns the icon before the page arrives. */
export default function SearchTabs() {
  const dict = useDictionary();
  const { locale } = useLocale();
  const labels = useTabLabels();
  const active = useActiveTab();
  const setPending = useSearchHeaderStore((s) => s.setPendingTab);
  const [pop] = useState(() => !popped);
  const refs = useRef<Partial<Record<SearchTab, HTMLAnchorElement | null>>>({});
  const [measured, setMeasured] = useState(false);

  useEffect(() => {
    popped = true;
  }, []);

  useIsoLayoutEffect(() => {
    const el = refs.current[active];
    if (!el) return;
    const measure = () => {
      const to = { tab: active, x: el.offsetLeft, width: el.offsetWidth };
      if (!to.width) return; // hidden on phones
      setMeasured(true);
      if (lineAt?.tab === to.tab && lineAt.x === to.x && lineAt.width === to.width) return;
      const slide = lineAt !== null && lineAt.tab !== to.tab && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      lineAt = to;
      if (slide) {
        animate(lineX, to.x, LINE_SPRING);
        animate(lineWidth, to.width, LINE_SPRING);
      } else {
        lineX.jump(to.x);
        lineWidth.jump(to.width);
      }
    };
    measure();
    // Fonts and breakpoints change the tab widths.
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.parentElement) ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, [active]);

  return (
    <nav className="home-tabs" aria-label={dict.search?.searchCategories ?? "Search categories"}>
      {SEARCH_TABS.map((id, i) => (
        <Link
          key={id}
          ref={(el) => {
            refs.current[id] = el;
          }}
          href={`/${locale}${TAB_PATH[id]}`}
          aria-current={id === active ? "page" : undefined}
          onClick={(e) => {
            // A new browser tab leaves this page as it is.
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && id !== active) setPending(id);
          }}
          className="home-tab"
          data-tab={id}
          style={{ "--icon-c": `${INSET[id][0]}px`, "--label-x": `${INSET[id][1]}px` } as React.CSSProperties}
        >
          <span className={pop ? "home-tab-icon home-tab-pop" : "home-tab-icon"} style={pop ? { animationDelay: `${i * 130}ms` } : undefined}>
            <TabIcon id={id} active={id === active} size={54} turn />
          </span>
          <span className="home-tab-label" style={{ color: id === active ? "#222222" : "#6c6c6c" }}>
            {labels[id]}
          </span>
          {/* Before the first measurement the line belongs to its tab, so the server can draw it. */}
          {!measured && id === active && <span aria-hidden className="home-tab-line" style={{ insetInline: 0 }} />}
        </Link>
      ))}
      {measured && <motion.span aria-hidden className="home-tab-line" style={{ left: 0, x: lineX, width: lineWidth }} />}
    </nav>
  );
}
