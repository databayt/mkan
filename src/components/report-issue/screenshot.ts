import { REPORT_LIMITS } from "../../lib/report-client/schema"

/**
 * Opt-in page screenshot. `html-to-image` (~7 kB gzipped) is imported only when
 * the reporter ticks the box, so it costs nothing until then. The dialog itself
 * is excluded from the capture.
 */

export interface Screenshot {
  blob: Blob
  /** Object URL for the thumbnail: revoke it when the screenshot is removed. */
  url: string
}

/** Nodes the capture must skip: the dialog/sheet, its overlay, and anything marked. */
export function shouldCapture(node: Node): boolean {
  if (!(node instanceof Element)) return true
  if (node.hasAttribute("data-report-ignore")) return false
  const slot = node.getAttribute("data-slot")
  return slot !== "dialog-overlay" && slot !== "sheet-overlay"
}

export async function captureScreenshot(): Promise<Screenshot> {
  const { toJpeg } = await import("html-to-image")
  const { innerWidth: width, innerHeight: height, scrollX, scrollY } = window
  const root = document.documentElement

  // Shrink until it fits the service's 2 MB cap.
  let blob: Blob | null = null
  for (const quality of [0.8, 0.6, 0.4]) {
    const dataUrl = await toJpeg(root, {
      quality,
      pixelRatio: 1,
      width,
      height,
      style: { transform: `translate(${-scrollX}px, ${-scrollY}px)`, margin: "0" },
      filter: shouldCapture,
      cacheBust: true,
    })
    blob = await (await fetch(dataUrl)).blob()
    if (blob.size <= REPORT_LIMITS.image.maxBytes) break
  }
  if (!blob || blob.size > REPORT_LIMITS.image.maxBytes) {
    throw new Error("screenshot too large")
  }
  return { blob, url: URL.createObjectURL(blob) }
}
