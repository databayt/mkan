import { NextRequest, NextResponse } from "next/server";
import {
  getLocationSuggestions,
  getPopularLocations,
  getZoneSuggestions,
} from "@/lib/actions/search-actions";
import { SEARCH_CONFIG } from "@/lib/schemas/search-schema";
import { rateLimitWithFallback, rateLimitResponse } from "@/lib/rate-limit";

export const revalidate = 3600; // Cache for 1 hour

export async function GET(request: NextRequest) {
  try {
    // Rate limiting
    const rl = await rateLimitWithFallback(request, "search");
    if (!rl.success) {
      return rateLimitResponse("Too many search requests");
    }
    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q") || "";
    const limitParam = searchParams.get("limit");
    const limit = limitParam
      ? Math.min(parseInt(limitParam), 20)
      : SEARCH_CONFIG.MAX_LOCATION_RESULTS;

    let locations;

    if (query.trim()) {
      locations = await getLocationSuggestions(query, limit);
    } else if (searchParams.get("zones") === "1") {
      // The "Where" panel's opening list: every Port Sudan zone ranked by how
      // many homes are in it. Deliberately not subject to the `limit` cap
      // above — the whole gazetteer is the point, and truncating it to 20
      // would drop zones the catalogue may grow into.
      locations = await getZoneSuggestions();
    } else {
      locations = await getPopularLocations(limit);
    }

    return NextResponse.json(
      {
        success: true,
        data: locations,
        count: locations.length,
      },
      {
        headers: {
          "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=7200",
          // The list is per country, and the country comes from the Host. Shared caches key on the full
          // URL (host included) already; this keeps any that don't from mixing the two sites.
          Vary: "Host",
        },
      }
    );
  } catch (error) {
    console.error("Location API error:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Failed to fetch locations",
        data: [],
      },
      { status: 500 }
    );
  }
}
