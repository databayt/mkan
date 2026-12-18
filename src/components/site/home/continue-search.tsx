"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PropertyImage } from "@/components/atom/property-image";
import { HomeRow } from "@/components/site/home/home-row";
import { datesLabel, lastSearchHref, loadLastSearch, type LastSearch } from "@/components/site/home/last-search";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import { useLocale } from "@/components/internationalization/use-locale";
import { lastSearchRow } from "@/lib/actions/search-actions";
import type { HomeCardData } from "@/lib/home-rows";

/**
 * "Continue your search": a band under the header and, below it, a row of homes for the same search.
 * Nothing is drawn until storage (read after mount: the page itself is static) says there is a search.
 * From then on the band and the row's space are held, so the page moves once; if the homes do not
 * come (none match, or the request fails) the row's space is let go and the band stays.
 */
export type ContinueState =
  | { phase: "none" }
  | { phase: "loading"; saved: LastSearch }
  | { phase: "ready"; saved: LastSearch; place: string; cards: HomeCardData[] };

/** A zone slug ("gasabo/remera") is no way to name a place; the last part, spaced, is. */
function plainPlace(text: string): string {
  return (text.split("/").pop() ?? text).replace(/-/g, " ");
}

export function useContinueSearch(): ContinueState {
  const { locale } = useLocale();
  const [state, setState] = useState<ContinueState>({ phase: "none" });

  useEffect(() => {
    const saved = loadLastSearch();
    if (!saved) return;
    let live = true;
    // Storage can only be read after mount: the page is static.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState({ phase: "loading", saved });
    lastSearchRow(saved.location, saved.checkIn, saved.checkOut, saved.guests, locale)
      .then((r) => live && setState({ phase: "ready", saved, place: r.place || plainPlace(saved.location), cards: r.cards }))
      .catch(() => live && setState({ phase: "ready", saved, place: plainPlace(saved.location), cards: [] }));
    return () => {
      live = false;
    };
  }, [locale]);

  return state;
}

function Tile({ card, back }: { card?: HomeCardData; back?: 1 | 2 }) {
  return (
    <div className="home-continue-photo" data-back={back}>
      {card?.image && <PropertyImage src={card.image} alt="" sizes="72px" blurDataURL={card.blur} seed={card.id} />}
    </div>
  );
}

export function ContinueBand({ state }: { state: Exclude<ContinueState, { phase: "none" }> }) {
  const { locale } = useLocale();
  const dict = useDictionary();
  const t = dict.home?.continueSearch;
  const ready = state.phase === "ready";
  const cards = ready ? state.cards : [];
  const dates = state.saved.checkIn && state.saved.checkOut ? datesLabel(state.saved.checkIn, state.saved.checkOut, locale) : "";
  const sub = ready ? [state.place, dates].filter(Boolean).join(" · ") : "";

  return (
    <div className="home-continue">
      <Link href={lastSearchHref(locale, state.saved)} prefetch={false} className="home-continue-link">
        <div className="home-continue-text">
          {/* Phone only: the card names the kind of search above its title. */}
          <div className="home-continue-kind">
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <path d="M3 15 16 3l13 12M6 13v16h8v-9h4v9h8V13" />
            </svg>
            <span>{dict.search?.homes ?? "Homes"}</span>
          </div>
          <div className="home-continue-title truncate">{t?.title ?? "Continue your search"}</div>
          {sub && (
            <div className="home-continue-sub">
              <span className="truncate">{sub}</span>
              {/* A chevron on the phone's card, an arrow on the wide line. */}
              <svg viewBox="0 0 32 32" aria-hidden="true" className="home-continue-arrow rtl:rotate-180">
                <path className="md:hidden" d="m12 4 11.3 11.3a1 1 0 0 1 0 1.4L12 28" />
                <path className="hidden md:block" d="M3 16h25M17 4l11.3 11.3a1 1 0 0 1 0 1.4L17 28" />
              </svg>
            </div>
          )}
        </div>
        {/* Nothing matched: no photos to stack. While the homes load, one grey tile holds the place. */}
        {(!ready || cards.length > 0) && (
          <div className="home-continue-stack" aria-hidden>
            {cards[2]?.image && <Tile card={cards[2]} back={2} />}
            {cards[1]?.image && <Tile card={cards[1]} back={1} />}
            <Tile card={cards[0]} />
          </div>
        )}
      </Link>
    </div>
  );
}

/** Grey stand-in for the row while its homes load; the same strip, so the cards land where it was. */
function RowSpace() {
  return (
    <div aria-hidden>
      <div className="mb-4 flex h-7 items-center">
        <div className="h-6 w-56 animate-pulse rounded-md bg-[#f2f2f2]" />
      </div>
      <div className="home-row overflow-hidden">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i}>
            <div className="home-card-photo animate-pulse" />
            <div style={{ height: 42 }} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ContinueRow({ state }: { state: ContinueState }) {
  const { locale } = useLocale();
  const t = useDictionary().home?.continueSearch;
  if (state.phase === "none") return null;
  if (state.phase === "loading") return <RowSpace />;
  if (state.cards.length === 0) return null;
  return (
    <HomeRow
      row={{
        key: "continue",
        title: (t?.basedOn ?? "Based on your {place} search").replace("{place}", state.place),
        href: lastSearchHref(locale, state.saved),
        cards: state.cards,
      }}
    />
  );
}
