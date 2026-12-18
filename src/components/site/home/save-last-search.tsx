"use client";

import { useEffect } from "react";
import { saveLastSearch, searchToSave } from "@/components/site/home/last-search";

/** Remembers the search this page was opened with, for "Continue your search" on the home page. Draws nothing. */
export function SaveLastSearch({ params }: { params: Record<string, string | undefined> }) {
  const key = JSON.stringify(params);
  useEffect(() => {
    const s = searchToSave(JSON.parse(key) as Record<string, string | undefined>);
    if (s) saveLastSearch(s);
  }, [key]);
  return null;
}
