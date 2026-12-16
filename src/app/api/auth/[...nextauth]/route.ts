import { NextRequest } from "next/server";
import { Auth } from "@auth/core";
import { GET as authGET, POST as authPOST, authOptions } from "../../../../../auth";
import { authOriginOf } from "@/lib/country";

/**
 * next-auth v5 rewrites every request to NEXTAUTH_URL's origin (reqWithEnvURL in next-auth/lib/env.js)
 * before Auth.js sees it, so a login on www.mkan.rw would build its OAuth redirect_uri, its callbacks
 * and its redirects on www.mkan.sd and come back with no session (databayt/mkan#158). On the Rwanda
 * host the request goes to Auth.js as it arrived, on that host's canonical origin. Only our own hosts
 * qualify — an arbitrary Host header falls through to the stock handler — and www.mkan.sd (or any host
 * equal to NEXTAUTH_URL) takes the stock handler too, so its behaviour is untouched.
 */
type Handler = (req: NextRequest) => Promise<Response>;

const onOwnHost = (stock: Handler): Handler => (req) => {
  const origin = authOriginOf(req.headers.get("host"), req.headers.get("x-forwarded-proto"));
  const home = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL;
  if (!origin || (home && new URL(home).origin === origin)) return stock(req);
  const { href, origin: seen } = req.nextUrl;
  return Auth(new NextRequest(href.replace(seen, origin), req), authOptions);
};

export const GET = onOwnHost(authGET);
export const POST = onOwnHost(authPOST);
