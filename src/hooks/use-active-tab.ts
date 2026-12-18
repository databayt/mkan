"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import useSearchHeaderStore, { type SearchTab } from "@/hooks/useSearchHeaderStore";

/** Where each tab lives, after `/{lang}`. A tab is a page, as on airbnb.com. */
export const TAB_PATH: Record<SearchTab, string> = {
  all: "",
  homes: "/homes",
  hotels: "/hotels",
  experiences: "/experiences",
  services: "/services",
};

/** Exported for tests. /homes, /listings and everything else that is not another tab's page is Homes. */
export function tabOf(pathname: string | null): SearchTab {
  // "/en", and "/en/country-rw" while the Rwanda home is prerendered, are the home page.
  const rest = (pathname ?? "").split("/").slice(2).filter((s) => s !== "country-rw");
  if (rest.length === 0) return "all";
  return rest[0] === "hotels" || rest[0] === "experiences" || rest[0] === "services" ? rest[0] : "homes";
}

/** The page's tab, or the one just tapped while its page is still loading. */
export function useActiveTab(): SearchTab {
  const pathname = usePathname();
  const pending = useSearchHeaderStore((s) => s.pendingTab);
  const setPending = useSearchHeaderStore((s) => s.setPendingTab);
  useEffect(() => setPending(null), [pathname, setPending]);
  return pending ?? tabOf(pathname);
}
