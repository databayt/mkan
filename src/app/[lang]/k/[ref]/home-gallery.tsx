"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { BlurImage } from "@/components/atom/blur-image";
import { byRoom, hasHomePhotos, type Room } from "@/lib/home-photos";

export interface GalleryLabels {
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
 * edge to edge, with its count; from lg one large picture beside up to four. A tap opens every photo, whole.
 * Photos made from the home's own video (mkan#170) are grouped by room there.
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

  const groups: { room: Room | null; urls: string[] }[] = hasHomePhotos(photos) ? byRoom(photos) : [{ room: null, urls: photos }];
  // Five pictures fill the wide grid, three or four make a pair beside the large one, two stand side by side.
  const cells = photos.length >= 5 ? 5 : photos.length >= 3 ? 3 : photos.length;

  return (
    <div className={className}>
      <div className="relative overflow-hidden bg-muted lg:hidden">
        <div ref={strip} className="k-strip no-scrollbar flex snap-x snap-mandatory overflow-x-auto">
          {photos.map((src, i) => (
            <button key={src} type="button" data-i={i} onClick={show} aria-label={labels.open} className="relative h-full w-full shrink-0 snap-center snap-always overflow-hidden">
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

      <div className="k-grid" data-n={cells}>
        {photos.slice(0, cells).map((src, i) => (
          <button key={src} type="button" onClick={show} aria-label={labels.open} className="group relative overflow-hidden bg-muted">
            {/* Lazy, so a phone, where this grid is not drawn, never downloads it. */}
            <BlurImage src={src} alt={i === 0 ? alt : ""} fill sizes={i === 0 ? "560px" : "(min-width: 1024px) 400px, 1px"} className="object-cover" {...(i === 0 ? { fetchPriority: "high" as const } : {})} />
            <span className="absolute inset-0 transition-colors group-hover:bg-black/[0.06]" aria-hidden />
            {i === cells - 1 && photos.length > 1 && <span className="k-all">{labels.open}</span>}
          </button>
        ))}
      </div>

      <dialog ref={tour} onClose={() => setOpen(false)} aria-label={labels.open} className="m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto bg-background text-foreground">
        <div className="sticky top-0 z-10 flex bg-background px-4 py-3">
          <button type="button" onClick={() => tour.current?.close()} aria-label={labels.close} className="flex size-10 items-center justify-center rounded-full hover:bg-muted">
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <div className="mx-auto w-full max-w-2xl space-y-8 px-4 pb-16">
          {open &&
            groups.map((g) => (
              <section key={g.room ?? "all"}>
                {g.room && <h2 className="mb-3 text-lg font-semibold">{labels.rooms[g.room]}</h2>}
                <div className="space-y-2">
                  {g.urls.map((src) => (
                    <div key={src} className={`relative overflow-hidden rounded-xl bg-muted ${g.room ? "aspect-[4/3]" : "aspect-[4/5]"}`}>
                      <BlurImage src={src} alt={g.room ? labels.rooms[g.room] : alt} fill sizes="(min-width: 672px) 640px, 100vw" className="object-contain" />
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
