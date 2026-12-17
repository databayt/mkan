"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Star } from "lucide-react";
import { PropertyImage } from "@/components/atom/property-image";
import { useFavorites } from "@/components/favorites/favorites-context";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import type { HomeCardData, HomeRowData } from "@/lib/home-rows";

const CARD_SIZES =
  "(max-width: 767px) 50vw, (max-width: 949px) 25vw, (max-width: 1127px) 20vw, (max-width: 1439px) 17vw, 15vw";

const Chevron = ({ back = false }: { back?: boolean }) => (
  <svg viewBox="0 0 32 32" aria-hidden="true" className={back ? "ltr:rotate-180" : "rtl:rotate-180"} style={{ width: 12, height: 12, fill: "none", stroke: "currentColor", strokeWidth: 4 }}>
    <path d="m12 4 11.3 11.3a1 1 0 0 1 0 1.4L12 28" />
  </svg>
);

function HomeCard({ card, priority }: { card: HomeCardData; priority: boolean }) {
  const dict = useDictionary();
  const t = dict.rental?.property?.card as Record<string, string> | undefined;
  const fav = useFavorites();
  const liked = fav.ready && fav.isFavorite(card.id);

  return (
    <div className="relative">
      <Link href={card.href} prefetch={false} className="block rounded-[20px]">
        <div className="home-card-photo">
          <PropertyImage src={card.image} alt={card.title} sizes={CARD_SIZES} priority={priority} blurDataURL={card.blur} seed={card.id} />
          {card.isGuestFavorite && (
            <span
              className="absolute start-3 top-3 whitespace-nowrap text-[#222222]"
              style={{
                padding: "5.5px 9.5px",
                borderRadius: 14,
                border: "1px solid rgb(255 255 255 / 0.5)",
                background: "rgb(255 255 255 / 0.8)",
                boxShadow: "0 0 0 1px rgb(0 0 0 / 0.02), 0 2px 6px 0 rgb(0 0 0 / 0.04), 0 4px 8px 0 rgb(0 0 0 / 0.1)",
                fontSize: 11,
                lineHeight: "13px",
                fontWeight: 600,
              }}
            >
              {dict.property?.guestFavorite?.title ?? "Guest favorite"}
            </span>
          )}
        </div>
        <div style={{ padding: "8px 4px 0" }}>
          <h3 className="home-clip truncate" style={{ letterSpacing: "normal", fontSize: 13, lineHeight: "16px", fontWeight: 500, color: "#222222" }}>
            {card.title}
          </h3>
          <p className="flex flex-wrap items-center" style={{ marginTop: 2, fontSize: 12, lineHeight: "16px", color: "#6c6c6c" }}>
            <span>{card.price}</span>
            {card.rating && (
              <>
                <span aria-hidden className="px-[3px] font-bold text-[#c1c1c1]">·</span>
                <Star aria-hidden style={{ width: 8, height: 8, fill: "currentColor", marginInlineEnd: 2.5 }} />
                <span>{card.rating}</span>
              </>
            )}
          </p>
        </div>
      </Link>
      <button
        type="button"
        onClick={() => fav.toggle(card.id)}
        aria-pressed={liked}
        aria-label={liked ? t?.removeFromWishlist ?? "Remove from wishlist" : t?.addToWishlist ?? "Add to wishlist"}
        className="absolute end-2 top-2 grid size-8 place-items-center rounded-full pt-0.5 transition-transform hover:scale-105 active:scale-95"
      >
        <svg viewBox="0 0 32 32" aria-hidden="true" style={{ width: 24, height: 24, overflow: "visible", stroke: "#ffffff", strokeWidth: 2, fill: liked ? "#ff385c" : "rgb(0 0 0 / 0.5)" }}>
          <path d="M16 28.7c7.2-4.9 14.3-10.9 14.3-18.1 0-1.9-.7-3.7-2.1-5.1a7.1 7.1 0 0 0-10.1 0L16 7.6l-2.1-2.1a7.1 7.1 0 0 0-10.1 0 7.2 7.2 0 0 0-2.1 5.1c0 7.2 7.1 13.2 14.3 18.1Z" />
        </svg>
      </button>
    </div>
  );
}

/** One titled row: the title links to the full list, the arrows move one screen of whole cards. */
export function HomeRow({ row, first = false }: { row: HomeRowData; first?: boolean }) {
  const dict = useDictionary();
  const t = dict.home?.places;
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    // scrollLeft runs negative under RTL; its size is the distance either way.
    const x = Math.abs(el.scrollLeft);
    setEdge({ start: x < 4, end: x + el.clientWidth >= el.scrollWidth - 4 });
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  const move = (dir: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    const rtl = getComputedStyle(el).direction === "rtl" ? -1 : 1;
    el.scrollBy({ left: dir * rtl * (el.clientWidth + 12), behavior: "smooth" });
  };

  const arrow =
    "grid size-7 place-items-center rounded-full bg-[#f2f2f2] text-[#222222] transition-colors hover:bg-[#ebebeb] disabled:text-[#c1c1c1] disabled:hover:bg-[#f2f2f2] disabled:opacity-50";

  return (
    <section aria-label={row.title}>
      <div className="mb-4 flex h-7 items-center justify-between">
        <Link href={row.href} prefetch={false} className="flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded-lg ps-0.5 md:flex-none md:justify-start">
          <h2 className="home-row-title home-clip truncate">{row.title}</h2>
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#f2f2f2] text-[#222222]">
            <svg viewBox="0 0 32 32" aria-hidden="true" className="rtl:rotate-180" style={{ width: 12, height: 12, fill: "none", stroke: "currentColor", strokeWidth: 4 }}>
              <path d="M3 16h25M17 4l11.3 11.3a1 1 0 0 1 0 1.4L17 28" />
            </svg>
          </span>
        </Link>
        {!(edge.start && edge.end) && (
          <div className="hidden gap-1 md:flex">
            <button type="button" className={arrow} disabled={edge.start} onClick={() => move(-1)} aria-label={t?.previous ?? "Previous homes"}>
              <Chevron back />
            </button>
            <button type="button" className={arrow} disabled={edge.end} onClick={() => move(1)} aria-label={t?.next ?? "More homes"}>
              <Chevron />
            </button>
          </div>
        )}
      </div>
      <div ref={ref} className="home-row" onScroll={measure}>
        {row.cards.map((c, i) => (
          <HomeCard key={c.id} card={c} priority={first && i < 2} />
        ))}
      </div>
    </section>
  );
}
