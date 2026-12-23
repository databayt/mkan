"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, Grip } from "lucide-react";
import { BlurImage } from "@/components/atom/blur-image";
import { PropertyImageFallback } from "@/components/atom/property-image-fallback";
import NavThumbnails from "@/components/listings/nav-thumbnails";
import { byRoom, hasHomePhotos, type Room } from "@/lib/home-photos";
import { tourLines } from "@/lib/photo-rooms";

export interface GalleryLabels {
  /** The full-screen view's heading. */
  tour: string;
  /** The one section of photos that carry no room. */
  all: string;
  /** "{n} photos". */
  count: string;
  countOne: string;
  /** "{n} of {total}" for a screen reader. */
  of: string;
  open: string;
  close: string;
  /** Where photos made from the video come from. */
  note: string;
  rooms: Record<Room, string>;
}

/**
 * A home's photos, first on its page and laid out as on an Airbnb room page: on a phone one picture at a time,
 * edge to edge, with its count; from lg one large picture beside up to four. A tap opens Airbnb's photo tour
 * (the room page's `.tour-*` layout), grouped by room for photos made from the home's own video (mkan#170).
 */
export function HomeGallery({ photos, alt, labels, actions, className = "" }: { photos: string[]; alt: string; labels: GalleryLabels; actions?: ReactNode; className?: string }) {
  const strip = useRef<HTMLDivElement>(null);
  const tour = useRef<HTMLDialogElement>(null);
  const [at, setAt] = useState(0);
  /** The photo the tour was opened on; null while it is closed. */
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    const box = strip.current;
    if (!box) return;
    const io = new IntersectionObserver(
      (es) => es.forEach((e) => e.isIntersecting && setAt(Number((e.target as HTMLElement).dataset.i))),
      { root: box, threshold: 0.6 },
    );
    Array.from(box.children).forEach((c) => io.observe(c));
    return () => io.disconnect();
  }, [photos]);

  useEffect(() => {
    const box = tour.current;
    if (open === null || !box) return;
    if (!box.open) box.showModal();
    if (open > 0) box.querySelector(`[data-photo="${open}"]`)?.scrollIntoView({ block: "center" });
    else box.scrollTop = 0;
  }, [open]);

  if (photos.length === 0) {
    return (
      <div className={className}>
        <div className="room-gallery-empty">
          <PropertyImageFallback className="bg-muted/40 object-contain p-6" />
        </div>
      </div>
    );
  }

  const groups: { room: Room | null; urls: string[] }[] = hasHomePhotos(photos) ? byRoom(photos) : [{ room: null, urls: photos }];
  const nameOf = (room: Room | null) => (room ? labels.rooms[room] : labels.all);
  // Five pictures fill the wide grid, three or four make a pair beside the large one, two stand side by side.
  const cells = photos.length >= 5 ? 5 : photos.length >= 3 ? 3 : photos.length;

  return (
    <div className={className}>
      <div className="relative overflow-hidden bg-muted lg:hidden">
        <div ref={strip} className="k-strip no-scrollbar flex snap-x snap-mandatory overflow-x-auto">
          {photos.map((src, i) => (
            <button key={src} type="button" data-i={i} onClick={() => setOpen(i)} aria-label={labels.open} className="relative h-full w-full shrink-0 snap-center snap-always overflow-hidden">
              <BlurImage
                src={src}
                alt={i === 0 ? alt : ""}
                fill
                sizes="(min-width: 1024px) 1px, 100vw"
                className="object-cover"
                {...(i === 0 ? { loading: "eager" as const, fetchPriority: "high" as const } : {})}
              />
            </button>
          ))}
        </div>
        <span aria-hidden dir="ltr" className="k-count tabular-nums">
          {at + 1} / {photos.length}
        </span>
        <span className="sr-only" aria-live="polite">
          {labels.of.replace("{n}", String(at + 1)).replace("{total}", String(photos.length))}
        </span>
      </div>

      <div className="k-gridbox">
        <div className="k-grid" data-n={cells}>
          {photos.slice(0, cells).map((src, i) => (
            <button key={src} type="button" onClick={() => setOpen(i)} aria-label={labels.open} className="group relative overflow-hidden bg-muted">
              {/* Lazy, so a phone, where this grid is not drawn, never downloads it. A lone picture stands whole. */}
              <BlurImage src={src} alt={i === 0 ? alt : ""} fill sizes={i === 0 ? (cells === 1 ? "(min-width: 1024px) 1120px, 1px" : "560px") : "(min-width: 1024px) 400px, 1px"} className={cells === 1 ? "object-contain" : "object-cover"} {...(i === 0 ? { fetchPriority: "high" as const } : {})} />
              <span className="absolute inset-0 transition-colors group-hover:bg-black/[0.06]" aria-hidden />
            </button>
          ))}
        </div>
        {photos.length > 1 && (
          <button type="button" className="k-all" onClick={() => setOpen(0)}>
            <Grip className="size-4" strokeWidth={1.5} aria-hidden />
            {labels.open}
          </button>
        )}
      </div>

      <dialog ref={tour} onClose={() => setOpen(null)} aria-label={labels.tour} className="m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto bg-white">
        {open !== null && (
          <div className="tour">
            <div className="tour-bar">
              <button type="button" className="tour-back" onClick={() => tour.current?.close()} aria-label={labels.close}>
                <ChevronLeft className="size-6 rtl:rotate-180" strokeWidth={1.5} aria-hidden />
              </button>
              <div className="tour-acts">{actions}</div>
            </div>
            <div className="tour-body">
              <h2 className="tour-h1">{labels.tour}</h2>
              {groups.length > 1 && (
                <>
                  <NavThumbnails
                    thumbs={groups.map((g) => ({ id: g.room ?? "all", label: nameOf(g.room), url: g.urls[0]! }))}
                    onSelect={(id) => tour.current?.querySelector(`[data-room="${id}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                  />
                  <div className="tour-rule" />
                </>
              )}
              {groups.map((g) => (
                <section key={g.room ?? "all"} data-room={g.room ?? "all"} className="tour-sec" aria-label={nameOf(g.room)}>
                  <div className="tour-label">
                    <h3 className="tour-h2">{nameOf(g.room)}</h3>
                    <p className="tour-count">{g.urls.length === 1 ? labels.countOne : labels.count.replace("{n}", String(g.urls.length))}</p>
                  </div>
                  <div className="tour-photos">
                    {tourLines(g.urls.map((url) => ({ url, portrait: false }))).map((line) => {
                      const cell = ({ url }: { url: string }) => (
                        <div key={url} data-photo={photos.indexOf(url)} className={`tour-ph ${line.kind === "full" ? "tour-full" : line.kind === "half" ? "tour-half" : ""}`}>
                          <BlurImage src={url} alt={nameOf(g.room)} fill sizes="(max-width: 767px) 100vw, 741px" className="object-cover" />
                        </div>
                      );
                      return line.kind === "pair" ? (
                        <div key={line.photos[0]!.url} className="tour-pair">
                          {line.photos.map(cell)}
                        </div>
                      ) : (
                        cell(line.photos[0]!)
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
