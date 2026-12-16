"use client";

import type { ReactNode } from "react";
import { useCountry } from "@/hooks/use-country";

/**
 * Sudan-only UI (intercity travel). It renders for the server and hides on the Rwanda site two ways:
 * `data-sd-only` is display:none under `html[data-country="RW"]` before first paint, and the hook drops
 * the node once React has hydrated — so nothing flashes and nothing mismatches. `display: contents`
 * keeps the wrapper out of the layout (menus, rows, flex nav).
 */
export function SdOnly({ children }: { children: ReactNode }) {
  const country = useCountry();
  if (country === "RW") return null;
  return (
    <div data-sd-only className="contents">
      {children}
    </div>
  );
}
