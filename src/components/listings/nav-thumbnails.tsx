"use client"

import { PropertyImage } from "@/components/atom/property-image"

export interface TourThumb {
  id: string
  label: string
  /** First photo of the room. */
  url: string
}

interface NavThumbnailsProps {
  thumbs: TourThumb[]
  onSelect: (id: string) => void
}

/** One thumbnail per room of the photo tour; a click scrolls to that room. Geometry: styles/room.css. */
export default function NavThumbnails({ thumbs, onSelect }: NavThumbnailsProps) {
  return (
    <div className="tour-thumbs">
      {thumbs.map((t) => (
        <button key={t.id} type="button" className="tour-thumb" onClick={() => onSelect(t.id)}>
          <span className="tour-thumb-img block">
            <PropertyImage src={t.url} alt="" variant="nearby" sizes="165px" />
          </span>
          <span className="tour-thumb-label">{t.label}</span>
        </button>
      ))}
    </div>
  )
}
