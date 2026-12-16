import { headers } from "next/headers";
import { authOriginOf, countryOfHost, type Country } from "@/lib/country";

/**
 * The country of the request in flight, from its Host header — the only source a server action may
 * trust (a client argument could name either country). Outside a request (a script, a test, a static
 * render) there is no Host, so it is Sudan. Never call this from a page that is statically rendered:
 * reading headers() would make it dynamic; those pages take their country from the route instead.
 */
export async function requestCountry(): Promise<Country> {
  try {
    const h = await headers();
    return countryOfHost(h.get("x-forwarded-host") ?? h.get("host"));
  } catch {
    return "SD";
  }
}

/**
 * The origin of the site the visitor is on — a known canonical host only — or null (localhost, a
 * workers.dev preview, an unknown Host). Auth redirects and the links in its emails use it so a login
 * on www.mkan.rw stays on www.mkan.rw while NEXTAUTH_URL names www.mkan.sd.
 */
export async function visitorOrigin(): Promise<string | null> {
  try {
    const h = await headers();
    return authOriginOf(h.get("x-forwarded-host") ?? h.get("host"), h.get("x-forwarded-proto"));
  } catch {
    return null;
  }
}
