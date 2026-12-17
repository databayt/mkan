"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import type { HomePlaceTab } from "@/lib/home-rows";

/** 17 places + "Show more" fill three rows of six; a phone gets 7 + the button. */
const FOLD = 17;
const FOLD_PHONE = 7;

/** Neighbourhoods that hold homes, by district: each links to its own list. */
export function HomePlaces({ tabs }: { tabs: HomePlaceTab[] }) {
  const t = useDictionary().home?.places;
  const [active, setActive] = useState(tabs[0]?.key);
  const [open, setOpen] = useState(false);
  const tab = tabs.find((x) => x.key === active) ?? tabs[0];
  if (!tab) return null;
  const hidden = tab.places.length - FOLD;

  return (
    <section className="bg-[#f7f7f7] py-12">
      <div className="home-gutter">
        <h2 className="text-[#222222]" style={{ fontSize: 22, lineHeight: "26px", fontWeight: 500 }}>
          {t?.title ?? "Find a home by neighbourhood"}
        </h2>
        <div role="tablist" className="no-scrollbar mt-[19px] flex gap-8 overflow-x-auto border-b border-[#dddddd]">
          {tabs.map((x) => (
            <button
              key={x.key}
              type="button"
              role="tab"
              aria-selected={x.key === tab.key}
              onClick={() => {
                setActive(x.key);
                setOpen(false);
              }}
              className={`relative shrink-0 whitespace-nowrap pb-[11px] ${x.key === tab.key ? "text-[#222222]" : "text-[#6c6c6c] hover:text-[#222222]"}`}
              style={{ fontSize: 14, lineHeight: "18px", fontWeight: 500 }}
            >
              {x.label}
              {x.key === tab.key && <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] rounded-t-[2px] bg-[#222222]" />}
            </button>
          ))}
        </div>
        <div className="home-places mt-8" style={{ fontSize: 14, lineHeight: "18px" }}>
          {tab.places.map((p, i) => (
            <Link
              key={p.key}
              href={p.href}
              prefetch={false}
              className={!open && i >= FOLD ? "hidden" : !open && i >= FOLD_PHONE ? "hidden md:block" : "block"}
            >
              <span className="home-clip block truncate font-medium text-[#222222]">{p.name}</span>
              <span className="home-clip block truncate text-[#6c6c6c]">{p.note}</span>
            </Link>
          ))}
          {!open && tab.places.length > FOLD_PHONE && (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className={`items-center gap-1 self-start font-medium text-[#222222] ${hidden > 0 ? "flex" : "flex md:hidden"}`}
            >
              {t?.showMore ?? "Show more"}
              <ChevronDown aria-hidden className="size-4" strokeWidth={2.5} />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
