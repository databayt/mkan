import { redirect } from "next/navigation"

import { TOUR_PARAM, TOUR_VALUE } from "@/components/listings/photo-tour-url"

/**
 * The photo tour is a dialog on the room page now (?modal=PHOTO_TOUR_SCROLLABLE). This old route
 * only forwards: the segment is the public code ("1002-01") and goes through untouched, never parsed
 * as a number (databayt/mkan#54, 1002-01 became 1002, another home's photos).
 */
export default async function PhotoTourRedirect({
  params,
}: {
  params: Promise<{ lang: string; id: string }>
}) {
  const { lang, id } = await params
  redirect(`/${lang}/listings/${id}?${TOUR_PARAM}=${TOUR_VALUE}`)
}
