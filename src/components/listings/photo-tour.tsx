"use client"

import { useEffect, useMemo } from "react"
import { useSearchParams } from "next/navigation"
import { Dialog as DialogPrimitive } from "radix-ui"
import { Phone } from "lucide-react"

import { PropertyImage } from "@/components/atom/property-image"
import { PropertyImageFallback } from "@/components/atom/property-image-fallback"
import { ShareIcon, HeartIcon } from "@/components/atom/icons"
import { useDictionary } from "@/components/internationalization/dictionary-context"
import { useLocale } from "@/components/internationalization/use-locale"
import { formatNumber } from "@/lib/i18n/formatters"
import { trackEvent } from "@/lib/analytics/beacon"
import { tourLines, tourSections, type TourSection } from "@/lib/photo-rooms"
import NavThumbnails from "./nav-thumbnails"
import {
  TOUR_PARAM,
  clearPendingPhoto,
  closePhotoTour,
  isTourOpen,
  peekPendingPhoto,
  resetTourHistory,
} from "./photo-tour-url"

interface PhotoTourContentProps {
  photos: string[]
  /** Listing.photoRooms as stored; anything unlabelled lands in one "All photos" section. */
  photoRooms: unknown
  /** The contact the room card calls; no phone, no button. */
  phone?: string | null
  listingId?: number
  isSaved?: boolean
  onShare?: () => void
  onSave?: () => void
  onClose: () => void
  /** Index in `photos` to scroll to on mount. */
  startAt?: number | null
}

/** The tour's page: top bar, room thumbnails, then each room's photos. Pure of the URL, so it is testable alone. */
export function PhotoTourContent({
  photos,
  photoRooms,
  phone,
  listingId,
  isSaved = false,
  onShare,
  onSave,
  onClose,
  startAt,
}: PhotoTourContentProps) {
  const dict = useDictionary()
  const { locale } = useLocale()
  const t = dict?.listings?.photoTour
  const sections = useMemo(() => tourSections(photos, photoRooms), [photos, photoRooms])
  const indexOf = useMemo(() => new Map(photos.map((u, i) => [u, i])), [photos])

  const roomName = (s: TourSection): string => {
    if (!s.room) return t?.allPhotos ?? "All photos"
    const name = (t?.rooms as Record<string, string> | undefined)?.[s.room] ?? s.room
    return s.n ? (t?.numbered ?? "{room} {n}").replace("{room}", name).replace("{n}", formatNumber(s.n, locale)) : name
  }
  const labelled = !(sections.length === 1 && sections[0]?.room === null)

  useEffect(() => {
    if (typeof startAt !== "number") return
    document.getElementById(`tour-photo-${startAt}`)?.scrollIntoView({ block: "center" })
    clearPendingPhoto()
  }, [startAt])

  const goTo = (id: string) => document.getElementById(`tour-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })
  const shareText = dict?.rental?.listing?.share ?? "Share"
  const saveText = dict?.rental?.listing?.save ?? "Save"
  const callText = dict?.property?.contactHost?.call ?? "Call"

  return (
    <div className="tour">
      <div className="tour-bar">
        <button type="button" className="tour-back" onClick={onClose} aria-label={t?.back ?? "Back to the home"}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="rtl:rotate-180">
            <path d="M15 18 9 12l6-6" />
          </svg>
        </button>
        <div className="tour-acts">
          <button type="button" className="room-act" onClick={onShare} aria-label={shareText}>
            <ShareIcon className="size-4" />
            <span className="hidden md:inline">{shareText}</span>
          </button>
          <button type="button" className="room-act hidden md:inline-flex" onClick={onSave} aria-pressed={isSaved}>
            <HeartIcon className={`size-4 ${isSaved ? "fill-red-500 text-red-500" : ""}`} />
            <span>{saveText}</span>
          </button>
        </div>
      </div>

      <div className="tour-body">
        <h1 className="tour-h1">{t?.heading ?? "Photo tour"}</h1>

        {photos.length === 0 ? (
          <div className="relative mx-auto mt-10 aspect-[4/3] w-full max-w-2xl overflow-hidden rounded-xl border bg-muted">
            <PropertyImageFallback className="object-contain p-6 bg-muted/40" />
          </div>
        ) : (
          <>
            {labelled && (
              <>
                <NavThumbnails
                  thumbs={sections.map((s) => ({ id: s.id, label: roomName(s), url: s.photos[0]?.url ?? "" }))}
                  onSelect={goTo}
                />
                <div className="tour-rule" />
              </>
            )}
            {sections.map((s) => {
              const label = roomName(s)
              return (
                <section key={s.id} id={`tour-${s.id}`} className="tour-sec" aria-label={label}>
                  <div className="tour-label">
                    <h2 className="tour-h2">{label}</h2>
                    {labelled && (
                      <p className="tour-count">{(t?.photoCount ?? "{n} photos").replace("{n}", formatNumber(s.photos.length, locale))}</p>
                    )}
                  </div>
                  <div className="tour-photos">
                    {tourLines(s.photos).map((line, li) => {
                      const cell = (p: { url: string }, n: number) => (
                        <div
                          key={p.url}
                          id={`tour-photo-${indexOf.get(p.url) ?? n}`}
                          className={`tour-ph ${line.kind === "full" ? "tour-full" : line.kind === "half" ? "tour-half" : ""}`}
                        >
                          <PropertyImage
                            src={p.url}
                            alt={(t?.photoAlt ?? "{label} photo {number}").replace("{label}", label).replace("{number}", String((indexOf.get(p.url) ?? n) + 1))}
                            variant="full"
                            sizes="(max-width: 767px) 100vw, 741px"
                          />
                        </div>
                      )
                      return line.kind === "pair" ? (
                        <div key={li} className={`tour-pair ${line.portrait ? "tour-pair-portrait" : ""}`}>
                          {line.photos.map((p, n) => cell(p, n))}
                        </div>
                      ) : (
                        cell(line.photos[0] as { url: string }, 0)
                      )
                    })}
                  </div>
                </section>
              )
            })}
          </>
        )}
      </div>

      {phone && (
        <a
          href={`tel:${phone}`}
          className="tour-call"
          onClick={() => typeof listingId === "number" && trackEvent(listingId, "CONTACT_PHONE_CLICK")}
        >
          <Phone className="size-5" aria-hidden="true" />
          {callText}
        </a>
      )}
    </div>
  )
}

/** The full-screen dialog, open exactly while ?modal=PHOTO_TOUR_SCROLLABLE is in the URL. */
export default function PhotoTourDialog(props: Omit<PhotoTourContentProps, "onClose" | "startAt">) {
  const dict = useDictionary()
  const open = isTourOpen(useSearchParams()?.get(TOUR_PARAM))

  // Closed by Back, a replace or a deleted param: the next open is a fresh history entry.
  useEffect(() => {
    if (!open) resetTourHistory()
  }, [open])

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && closePhotoTour()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-label={dict?.listings?.photoTour?.heading ?? "Photo tour"}
          aria-describedby={undefined}
          className="fixed inset-0 z-50 overflow-y-auto bg-white outline-none"
        >
          <DialogPrimitive.Title className="sr-only">{dict?.listings?.photoTour?.heading ?? "Photo tour"}</DialogPrimitive.Title>
          <PhotoTourContent {...props} onClose={closePhotoTour} startAt={peekPendingPhoto()} />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
