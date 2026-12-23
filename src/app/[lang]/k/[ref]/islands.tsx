"use client";

import { useEffect, useRef, useState } from "react";
import { AMENITY_ICONS, featureIcon } from "@/components/listings/feature-icons";
import { FlagIcon, ReportListingDialog } from "@/components/listings/report-listing";
import { HeartIcon } from "@/components/atom/icons";
import { useFavorites } from "@/components/favorites/favorites-context";

/** The heart beside Share, the same saved list as everywhere else. */
export function SaveHome({ id, label, as }: { id: number; label: string; as: "text" | "round" }) {
  const fav = useFavorites();
  const saved = fav.ready && fav.isFavorite(id);
  return (
    <button type="button" className={as === "round" ? "k-round" : "room-act"} onClick={() => fav.toggle(id)} aria-pressed={saved} aria-label={label}>
      <HeartIcon className={`size-4 ${saved ? "fill-red-500 text-red-500" : ""}`} />
      {as === "text" && <span>{label}</span>}
    </button>
  );
}

/** A long description folds to eight lines; the button shows only when something is folded away. */
export function About({ text, more, less }: { text: string; more: string; less: string }) {
  const body = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useEffect(() => {
    const el = body.current;
    if (el) setLong(el.scrollHeight > el.clientHeight + 1);
  }, [text]);
  return (
    <>
      <div ref={body} dir="auto" className={`whitespace-pre-line text-start text-base leading-6 ${open ? "" : "line-clamp-8"}`}>
        {text}
      </div>
      {long && (
        <button type="button" className="k-more mt-4" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? less : more}
        </button>
      )}
    </>
  );
}

/** "What this place offers": two columns from lg, ten shown there and five on a phone until asked for all. */
export function Offers({ items, all, less }: { items: { key: string; label: string }[]; all: string; less: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ul className="k-offers" data-open={open || undefined}>
        {items.map(({ key, label }) => {
          const Icon = featureIcon(AMENITY_ICONS, key);
          return (
            <li key={key}>
              <Icon className="size-6 shrink-0" strokeWidth={1.5} aria-hidden />
              <span>{label}</span>
            </li>
          );
        })}
      </ul>
      {items.length > 5 && (
        <button type="button" className={`k-more mt-6 ${items.length > 10 ? "" : "lg:hidden"}`} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? less : all}
        </button>
      )}
    </>
  );
}

/** The phone's closing "Report this listing" row (the desktop link sits under the card). */
export function ReportRow({ code, label }: { code: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-3 text-base font-medium underline underline-offset-[3px]">
        <FlagIcon />
        {label}
      </button>
      <ReportListingDialog open={open} onOpenChange={setOpen} code={code} />
    </>
  );
}
