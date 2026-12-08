"use client";

import { useDictionary } from "@/components/internationalization/dictionary-context";
import { companyLine } from "@/lib/company";
import { cn } from "@/lib/utils";

/** Who is behind Mkan, with the TIN — one line, shown by every footer. */
export function CompanyLine({ className }: { className?: string }) {
  const dict = useDictionary();
  return <p className={cn("text-xs text-muted-foreground", className)}>{companyLine(dict.siteFooter?.productOf)}</p>;
}
