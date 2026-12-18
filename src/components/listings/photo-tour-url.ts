/**
 * The photo tour lives in the URL: ?modal=PHOTO_TOUR_SCROLLABLE is open, anything else is closed
 * (Airbnb's own parameter, so a pasted link opens it). Opening pushes a history entry so Back closes it;
 * history.pushState/replaceState are seen by Next's useSearchParams. Browser-only helpers.
 */
export const TOUR_PARAM = "modal";
export const TOUR_VALUE = "PHOTO_TOUR_SCROLLABLE";

// True while the entry on top of the stack is one this page pushed (so Back is a close, not a leave).
let pushed = false;
// The photo a gallery click wants the tour scrolled to; read once the tour has mounted.
let pendingPhoto: number | null = null;

export const isTourOpen = (value: string | null | undefined): boolean => value === TOUR_VALUE;

/** Opens the tour, scrolled to photo `photo` (index in the home's photo list) when given. */
export function openPhotoTour(photo?: number): void {
  const url = new URL(window.location.href);
  url.searchParams.set(TOUR_PARAM, TOUR_VALUE);
  pendingPhoto = typeof photo === "number" ? photo : null;
  pushed = true;
  window.history.pushState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

/** Back when we pushed the entry; otherwise the same URL without the parameter (other params stay). */
export function closePhotoTour(): void {
  if (pushed) {
    pushed = false;
    window.history.back();
    return;
  }
  const url = new URL(window.location.href);
  url.searchParams.delete(TOUR_PARAM);
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

/** The tour is closed (Back, or a replace): the next open starts a fresh entry. */
export function resetTourHistory(): void {
  pushed = false;
}

export const peekPendingPhoto = (): number | null => pendingPhoto;
export function clearPendingPhoto(): void {
  pendingPhoto = null;
}
