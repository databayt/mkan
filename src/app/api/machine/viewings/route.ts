import { NextRequest, NextResponse } from "next/server";

import { loadViewingsFeed } from "@/lib/monetize/machine-feed";
import { tokenOk } from "@/lib/monetize/machine-feed-pure";

/**
 * Read-only feed for the Kun app's Sales > Mkan tab (kun#317, machine#122). Called by kun's
 * /api/machine/sales/mkan/viewings with `Authorization: Bearer $MKAN_MACHINE_TOKEN`; closed when the token is unset.
 * Phones come back as their last three digits, tenants never by name.
 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!tokenOk(request.headers.get("authorization"), process.env.MKAN_MACHINE_TOKEN)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await loadViewingsFeed(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
}
