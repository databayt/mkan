"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { BlurImage } from "@/components/atom/blur-image";
import { byRoom, type Room } from "@/lib/home-photos";

export interface GalleryLabels {
  /** "{n} of {total}" for a screen reader. */
  of: string;
  open: string;
  close: string;
  /** Where the photos come from, under the gallery. */
  note: string;
  rooms: Record<Room, string>;
}

/**
 * The photos made from a home's own video (mkan#170), first on its page like an Airbnb listing: one 4:3 picture
 * at a time with its count, and a tap opens every photo, whole, grouped by room. The line under it says where
 * the photos come from. Homes without made photos never render this.
 */
export function HomeGallery({ photos, alt, labels, className = "" }: { photos: string[]; alt: string; labels: GalleryLabels; className?: string }) {
  const strip = useRef<HTMLDivElement>(null);
  const tour = useRef<HTMLDialogElement>(null);
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);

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

  const show = () => {
    setOpen(true);
    tour.current?.showModal();
  };

  return (
    <div className={className}>
      <div className="relative -mx-4 overflow-hidden bg-muted sm:mx-0 sm:rounded-2xl">
        <div ref={strip} className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto">
          {photos.map((src, i) => (
            <button key={src} type="button" data-i={i} onClick={show} aria-label={labels.open} className="relative aspect-[4/3] w-full shrink-0 snap-center snap-always overflow-hidden">
              <BlurImage
                src={src}
                alt={i === 0 ? alt : ""}
                fill
                sizes="(min-width: 1024px) 640px, (min-width: 512px) 512px, 100vw"
                className="object-cover"
                {...(i === 0 ? { loading: "eager" as const, fetchPriority: "high" as const } : {})}
              />
            </button>
          ))}
        </div>
        <span aria-hidden dir="ltr" className="pointer-events-none absolute bottom-3 end-3 rounded-md bg-black/65 px-2.5 py-1 text-xs font-medium tabular-nums text-white">
          {at + 1} / {photos.length}
        </span>
        <span className="sr-only" aria-live="polite">
          {labels.of.replace("{n}", String(at + 1)).replace("{total}", String(photos.length))}
        </span>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{labels.note}</p>

      <dialog ref={tour} onClose={() => setOpen(false)} aria-label={labels.open} className="m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto bg-background text-foreground">
        <div className="sticky top-0 z-10 flex bg-background px-4 py-3">
          <button type="button" onClick={() => tour.current?.close()} aria-label={labels.close} className="flex size-10 items-center justify-center rounded-full hover:bg-muted">
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <div className="mx-auto w-full max-w-2xl space-y-8 px-4 pb-16">
          {open &&
            byRoom(photos).map((g) => (
              <section key={g.room}>
                <h2 className="mb-3 text-lg font-semibold">{labels.rooms[g.room]}</h2>
                <div className="space-y-2">
                  {g.urls.map((src) => (
                    <div key={src} className="relative aspect-[4/3] overflow-hidden rounded-xl bg-muted">
                      <BlurImage src={src} alt={labels.rooms[g.room]} fill sizes="(min-width: 672px) 640px, 100vw" className="object-contain" />
                    </div>
                  ))}
                </div>
              </section>
            ))}
        </div>
      </dialog>
    </div>
  );
}
