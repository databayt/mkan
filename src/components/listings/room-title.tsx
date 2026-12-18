"use client"

import { ShareIcon, HeartIcon } from "@/components/atom/icons"
import { useDictionary } from "@/components/internationalization/dictionary-context"

interface RoomTitleProps {
  title: string
  isSaved: boolean
  onShare: () => void
  onSave: () => void
}

/** The room page's title row: the title, then Share and Save at the end. No rating or place line under it. */
export default function RoomTitle({ title, isSaved, onShare, onSave }: RoomTitleProps) {
  const dict = useDictionary()
  return (
    <div className="room-titlerow">
      <h1 className="room-h1">{title}</h1>
      <div className="room-acts">
        <button type="button" className="room-act" onClick={onShare}>
          <ShareIcon className="size-4" />
          {dict?.rental?.listing?.share ?? "Share"}
        </button>
        <button type="button" className="room-act" onClick={onSave} aria-pressed={isSaved}>
          <HeartIcon className={`size-4 ${isSaved ? "fill-red-500 text-red-500" : ""}`} />
          {dict?.rental?.listing?.save ?? "Save"}
        </button>
      </div>
    </div>
  )
}
