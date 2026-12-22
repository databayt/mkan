"use client";

import { useState } from "react";
import { Check, Share2 } from "lucide-react";

import { trackSignal } from "@/lib/analytics/beacon";
import { friendLink } from "@/lib/analytics/source";

/**
 * "Send this home to a friend" (inbound experiment, 2026-12-08; docs/demand.md). The phone's share sheet,
 * else the link is copied, else it is shown to copy by hand. The visitor chooses who gets it; Mkan sends
 * nothing. A tap is counted (`share`), whether or not they finish sending.
 */
export function ShareHome({ lang, code, labels, as = "button" }: { lang: string; code: string; labels: { share: string; copied: string; short: string }; as?: "button" | "round" | "text" }) {
  const [copied, setCopied] = useState(false);
  const [link, setLink] = useState<string | null>(null);

  async function share() {
    const url = friendLink(window.location.origin, lang, code);
    trackSignal("share", "k");
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ url });
        return;
      } catch (error) {
        // Closing the sheet is an answer; any other failure falls through to copying.
        if ((error as Error).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setLink(url);
    }
  }

  const Icon = copied ? Check : Share2;
  if (as !== "button")
    return (
      <div className="relative">
        <button type="button" onClick={share} aria-label={labels.share} className={as === "round" ? "k-round" : "room-act"}>
          <Icon className="size-4" aria-hidden />
          {as === "text" && <span aria-live="polite">{copied ? labels.copied : labels.short}</span>}
        </button>
        {link && (
          <p dir="ltr" className="absolute end-0 top-full z-10 mt-2 w-64 select-all break-all rounded-lg bg-background p-3 text-xs text-foreground shadow-lg">
            {link}
          </p>
        )}
      </div>
    );

  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={share}
        className="flex w-full items-center justify-center gap-2 rounded-full py-3 text-[15px] font-medium ring-1 ring-border transition-colors hover:bg-muted"
      >
        <Icon className="size-4" aria-hidden />
        <span aria-live="polite">{copied ? labels.copied : labels.share}</span>
      </button>
      {link && (
        <p dir="ltr" className="mt-2 select-all break-all text-center text-xs text-muted-foreground">
          {link}
        </p>
      )}
    </div>
  );
}
