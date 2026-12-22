import { unstable_cache } from "next/cache";
import { db } from "@/lib/db";
import { MAX_MONTHLY_RENT } from "@/lib/listing-gate-pure";
import { MIN_MONTHLY_RENT } from "./clean-pure";
import { areaRents, BEDROOM_CHOICES, type AreaRents, type RentRow } from "./area-rents-pure";

/** Asking rents of the published monthly homes in Rwanda whose area is known. */
export const rwandaAreaRents = unstable_cache(
  async (): Promise<AreaRents> =>
    areaRents(
      await db.$queryRaw<RentRow[]>`
        SELECT COALESCE(loc.neighbourhood, loc.sector) AS zone, l.bedrooms, l."priceMonth" AS rent
        FROM "Listing" l JOIN "Location" loc ON loc.id = l."locationId"
        WHERE l."isPublished" = true AND l.draft = false AND l."rentPeriod" = 'MONTHLY' AND l.currency = 'RWF'
          AND loc.country = 'Rwanda' AND COALESCE(loc.neighbourhood, loc.sector) IS NOT NULL
          AND l.bedrooms BETWEEN ${BEDROOM_CHOICES[0]} AND ${BEDROOM_CHOICES.at(-1)}
          AND l."priceMonth" BETWEEN ${MIN_MONTHLY_RENT} AND ${MAX_MONTHLY_RENT}`,
    ),
  ["rwanda-area-rents"],
  { revalidate: 3600, tags: ["listings"] },
);
