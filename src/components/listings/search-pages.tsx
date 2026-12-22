"use client"

import { useDictionary } from "@/components/internationalization/dictionary-context"
import { useLocale } from "@/components/internationalization/use-locale"
import { formatNumber } from "@/lib/i18n/formatters"
import { SEARCH_PAGE_SIZE } from "./search-page-size"
import { useSearch } from "./search-provider"

/** Pages to show, 0-based, null for a gap: 1 2 3 4 … 47 at the start, 1 … 6 7 8 … 47 in the middle. */
export function pageList(page: number, count: number): (number | null)[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i)
  const from = Math.max(1, page < 3 ? 1 : page - 1)
  const to = Math.min(count - 2, page < 3 ? 3 : page + 1)
  const mid = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  return [0, ...(from > 1 ? [null] : []), ...mid, ...(to < count - 2 ? [null] : []), count - 1]
}

export function SearchPages() {
  const { page, total, loading, goToPage } = useSearch()
  const { locale } = useLocale()
  const sp = useDictionary().rental?.searchPage as Record<string, string> | undefined
  const count = Math.ceil(total / SEARCH_PAGE_SIZE)
  if (count < 2) return null

  const arrow = (to: number, label: string, d: string) => (
    <button type="button" aria-label={label} disabled={loading || to < 0 || to >= count} onClick={() => goToPage(to)} className="search-page">
      <svg viewBox="0 0 32 32" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={4} aria-hidden className="rtl:rotate-180">
        <path d={d} />
      </svg>
    </button>
  )

  return (
    <nav aria-label={sp?.pages ?? "Pages"} className="flex justify-center gap-2 sm:gap-4" style={{ paddingTop: 48 }}>
      {arrow(page - 1, sp?.previousPage ?? "Previous page", "M20 28 8.7 16.7a1 1 0 0 1 0-1.4L20 4")}
      {pageList(page, count).map((p, i) =>
        p === null ? (
          <span key={`gap-${i}`} className="grid size-8 place-items-center" aria-hidden>
            …
          </span>
        ) : (
          <button key={p} type="button" aria-current={p === page ? "page" : undefined} disabled={loading} onClick={() => p !== page && goToPage(p)} className="search-page">
            {formatNumber(p + 1, locale)}
          </button>
        ),
      )}
      {arrow(page + 1, sp?.nextPage ?? "Next page", "m12 4 11.3 11.3a1 1 0 0 1 0 1.4L12 28")}
    </nav>
  )
}
