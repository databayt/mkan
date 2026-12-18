"use client";

import { useState } from "react";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import { useLocale } from "@/components/internationalization/use-locale";
import { FlagIcon, ReportListingDialog } from "./report-listing";

/**
 * Mobile "Report this listing": the closing REPORT_TO_AIRBNB row of the Airbnb room PDP, the flag
 * glyph and underlined label (`sections/17-REPORT_TO_AIRBNB.html`). Tapping it opens the report
 * flow, the same dialog the desktop link under the room card opens (report-listing.tsx).
 */
export default function MobileReportListing({ code }: { code: string }) {
  const { locale } = useLocale();
  const dict = useDictionary();
  const [open, setOpen] = useState(false);

  return (
    <>
      {/* A hairline rule off the carousel above it (ref: border-top #DDDDDD over the report
          section), then the flag + underlined label. Aligned to the px-6 mobile inset like the
          other PDP sections; the tail below is trimmed since the fixed reserve bar already adds clearance. */}
      <div className="md:hidden relative px-6 pb-4 pt-6 before:absolute before:inset-x-6 before:top-0 before:h-px before:bg-[#DDDDDD] before:content-['']">
        <button
          type="button"
          onClick={() => setOpen(true)}
          data-testid="report-listing-button"
          className="flex items-center gap-3 text-base font-semibold text-[#222222] underline underline-offset-[3px]"
        >
          <FlagIcon />
          {dict?.rental?.listing?.reportListing?.link ?? (locale === "ar" ? "الإبلاغ عن هذا الإعلان" : "Report this listing")}
        </button>
      </div>
      <ReportListingDialog open={open} onOpenChange={setOpen} code={code} />
    </>
  );
}
