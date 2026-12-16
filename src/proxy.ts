/**
 * Next.js 16 Proxy (formerly "middleware"). Runs at the edge before pages
 * and API routes resolve. Responsibilities:
 *   1. Enforce locale prefix on all page routes (redirect if missing).
 *   2. Route-level auth gating (redirect anonymous users to /login).
 *   3. Attach security headers (X-Frame-Options, CSP in production, etc.).
 *
 * File was renamed from middleware.ts to proxy.ts per the Next 16
 * migration: https://nextjs.org/docs/messages/middleware-to-proxy
 */
import { NextRequest, NextResponse } from 'next/server';
import { decode } from 'next-auth/jwt';
import { match } from '@formatjs/intl-localematcher';
import Negotiator from 'negotiator';
import { i18n } from './components/internationalization/config';
import {
  COUNTRIES,
  RW_INTERNAL_SEGMENT,
  countryOfHost,
  isRwOnlyPath,
  offeredLocales,
  rwLive,
  type Country,
} from './lib/country';
import {
  publicRoutes,
  authRoutes,
  protectedPrefixes,
  apiAuthPrefix,
  DEFAULT_LOGIN_REDIRECT,
} from '../routes';

const locales: readonly string[] = i18n.locales;
const defaultLocale = i18n.defaultLocale;

// Canonical production host (MUST match NEXTAUTH_URL) and the aliases that
// permanently redirect to it. Edge runtime — keep this static.
// The apex is the alias that matters: Auth.js sets a host-only session cookie
// and builds its post-login redirect from NEXTAUTH_URL, so a login on mkan.sd
// stored the cookie on the apex and then sent the browser to www, which never
// saw it — back to /login. Host WhatsApp links use the apex, so it can't just
// be dropped; its page loads go to www before anyone signs in.
const CANONICAL_HOST = 'www.mkan.sd';
const STALE_HOSTS = new Set([
  'mkan.sd',
  'mk.databayt.org',
  'mkan.databayt.org',
  'www.mk.databayt.org',
]);
// The Rwanda site's apex goes to its www the same way (databayt/mkan#158).
const RW_APEX = COUNTRIES.RW.apex;
const RW_CANONICAL_HOST = new URL(COUNTRIES.RW.origin).host;

// ---------------------------------------------------------------------------
// Auth helpers
// ---------------------------------------------------------------------------

// The /find agent's anonymous visitor cookie (AGENT_COOKIE in src/components/agent/profile.ts —
// not imported: that module reaches the database and the proxy stays light).
const AGENT_COOKIE = 'mkan_agent';

const SESSION_COOKIE =
  process.env.NODE_ENV === 'production' ? '__Secure-next-auth.session-token' : 'next-auth.session-token';

type SessionState = 'none' | 'valid' | 'stale';

/**
 * Whether the session cookie is one this deployment signed. Its mere presence used to count as
 * signed in: after AUTH_SECRET rotates, an old cookie would send /login → dashboard → /login in a
 * loop (hogwarts 2026-09-13). A cookie that does not decode is "stale" — treated as signed out and
 * expired on the response, so the next request starts clean. Without a secret here (local tooling)
 * presence still counts; the pages' auth() decides.
 */
async function sessionState(request: NextRequest): Promise<SessionState> {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return 'none';
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) return 'valid';
  try {
    return (await decode({ token, secret, salt: SESSION_COOKIE })) ? 'valid' : 'stale';
  } catch {
    return 'stale';
  }
}

/** Expire a cookie this deployment cannot read, with the attributes auth.ts set it with. */
function expireStaleSession(response: NextResponse): NextResponse {
  const isProduction = process.env.NODE_ENV === 'production';
  response.cookies.set(SESSION_COOKIE, '', {
    path: '/',
    maxAge: 0,
    httpOnly: true,
    sameSite: isProduction ? 'strict' : 'lax',
    secure: isProduction,
  });
  return response;
}

function getPathWithoutLocale(pathname: string): string {
  for (const locale of locales) {
    if (pathname.startsWith(`/${locale}/`)) return pathname.slice(locale.length + 1);
    if (pathname === `/${locale}`) return '/';
  }
  return pathname;
}

function isPublicRoute(path: string): boolean {
  return (
    publicRoutes.includes(path) ||
    publicRoutes.some((route) => path.startsWith(route + '/'))
  );
}

function isAuthRoute(path: string): boolean {
  return authRoutes.includes(path);
}

function isProtectedRoute(path: string): boolean {
  return protectedPrefixes.some((prefix) => path.startsWith(prefix));
}

// ---------------------------------------------------------------------------
// Origin check (CSRF defense-in-depth beyond NextAuth's own token)
// ---------------------------------------------------------------------------

/**
 * For state-changing methods, require Origin header to match Host header.
 * Blocks cross-origin form posts from attacker-controlled pages that ride
 * the victim's session cookie. Browsers omit Origin on top-level form GETs
 * but send it on POST/PUT/PATCH/DELETE, so same-origin flows pass cleanly.
 */
function isOriginMismatch(request: NextRequest): boolean {
  const method = request.method.toUpperCase();
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return false;

  const origin = request.headers.get('origin');
  const host = request.headers.get('host');
  if (!origin || !host) return false;

  // ALLOWED_ORIGINS lets staging/preview environments accept known external
  // origins (Stripe webhooks, Vercel preview frames, etc.). Comma-separated.
  const extraOrigins = (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  try {
    const originHost = new URL(origin).host;
    if (originHost === host) return false;
    if (extraOrigins.some((allowed) => origin === allowed)) return false;
    return true;
  } catch {
    return true;
  }
}

// ---------------------------------------------------------------------------
// Security headers
// ---------------------------------------------------------------------------

function buildCsp(options: { isDev: boolean }): string {
  // unsafe-eval is required by Next dev for HMR. In production it's dropped.
  // unsafe-inline is retained until Phase 4 ships per-request nonce threading
  // through `next/headers` into inline <script> tags (see plan EPIC F2.S5 and
  // Phase 4 Q3). Removing it prematurely breaks Next.js inline bootstrap.
  // static.cloudflareinsights.com is the Web Analytics beacon Cloudflare
  // auto-injects on the proxied zone. It loads from a versioned path
  // (/beacon.min.js/v…), so allow the host — the exact /beacon.min.js path
  // Cloudflare's FAQ suggests never matches. It reports to this origin's
  // /cdn-cgi/rum, which connect-src 'self' already covers.
  const scriptSrc = options.isDev
    ? "script-src 'self' 'unsafe-eval' 'unsafe-inline' https://maps.googleapis.com https://api.mapbox.com https://js.stripe.com https://static.cloudflareinsights.com"
    : "script-src 'self' 'unsafe-inline' https://maps.googleapis.com https://api.mapbox.com https://js.stripe.com https://static.cloudflareinsights.com";

  const directives = [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://api.mapbox.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: https: blob:",
    // Nav-tab twirl webms, the transport hero video, and its poster stream
    // straight from the CDN (not via /_next/image); without media-src they
    // fall back to default-src 'self' and are blocked under enforced CSP.
    "media-src 'self' https://cdn.databayt.org",
    // Mapbox GL spawns its render worker from a blob: URL; without worker-src
    // this falls back to default-src 'self' and is blocked under enforced CSP.
    "worker-src 'self' blob:",
    "connect-src 'self' https://api.mapbox.com https://events.mapbox.com https://*.amazonaws.com https://api.stripe.com https://translation.googleapis.com",
    "frame-src 'self' https://www.google.com https://js.stripe.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  // upgrade-insecure-requests is ignored in report-only mode (browsers warn),
  // so only emit it for the enforced production policy.
  if (!options.isDev) directives.push("upgrade-insecure-requests");
  return directives.join('; ');
}

function addSecurityHeaders(response: NextResponse, requestId?: string, persistLocale?: string) {
  // Request-id correlation: every response carries the id; downstream logs
  // (instrumentation onRequestError) read it back off the request headers.
  if (requestId) response.headers.set('X-Request-Id', requestId);
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('X-XSS-Protection', '1; mode=block');
  // geolocation=(self), NOT geolocation=() — an empty allowlist disables the
  // feature for every origin including our own, so `getCurrentPosition` fired
  // PERMISSION_DENIED no matter what the user granted. That silently broke the
  // "Nearby" search row and the host address picker. The same trap muted the
  // /find composer's dictation mic, so microphone is (self) too; camera stays off.
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(self)');
  // Sanity marker — integration tests assert this to confirm the proxy
  // actually executed on a given response.
  response.headers.set('X-Mw-Ran', '1');

  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction) {
    response.headers.set(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains; preload'
    );
    response.headers.set('Content-Security-Policy', buildCsp({ isDev: false }));
  } else {
    // Dev ships CSP in Report-Only mode so violations surface in the console
    // without breaking the inner-loop. Upgrade to enforced once Phase 4 ships
    // the nonce flow.
    response.headers.set(
      'Content-Security-Policy-Report-Only',
      buildCsp({ isDev: true })
    );
  }

  // Persist the active locale so a later no-locale redirect — notably the
  // post-login DEFAULT_LOGIN_REDIRECT ("/hosting/listings"), which carries no
  // locale prefix — resolves to the language the user is actually viewing
  // instead of falling back to Accept-Language or the default locale. Without
  // this, a first-request deep link to /en/login can land the user in /ar after
  // login. Mirrors the cookie the add-locale redirect already sets.
  if (persistLocale) {
    response.cookies.set('NEXT_LOCALE', persistLocale, {
      maxAge: 365 * 24 * 60 * 60,
      sameSite: 'lax',
      secure: isProduction,
    });
  }
}

// ---------------------------------------------------------------------------
// Locale detection
// ---------------------------------------------------------------------------

function getLocale(request: NextRequest, country: Country) {
  // The languages this host offers: Rwanda's four, Sudan's two once the switch is on, and until then
  // exactly the three Sudan has always negotiated over.
  const offered = offeredLocales(country).filter((l) => locales.includes(l));
  const fallback = country === 'RW' ? COUNTRIES.RW.defaultLocale : defaultLocale;

  const cookieLocale = request.cookies.get('NEXT_LOCALE')?.value;
  if (cookieLocale && offered.includes(cookieLocale)) {
    return cookieLocale;
  }

  const headers = {
    'accept-language': request.headers.get('accept-language') ?? '',
  };

  const languages = new Negotiator({ headers }).languages();

  // rw is matched only on an explicit rw/rw-RW (or kin) tag. The best-fit
  // matcher would otherwise map French browsers to Kinyarwanda (French is an
  // official language of Rwanda) — on the Rwanda site a French browser gets fr,
  // never rw. Everything else negotiates over the rest of the offered locales,
  // so the Sudan site's behaviour is unchanged.
  const isBase = (tag: string, bases: string[]) =>
    bases.includes(tag.toLowerCase().split('-')[0] ?? '');
  const negotiable = offered.filter((l) => l !== 'rw');
  if (offered.includes('rw')) {
    const firstRw = languages.findIndex((tag) => isBase(tag, ['rw', 'kin']));
    if (firstRw !== -1) {
      const firstOther = languages.findIndex((tag) => isBase(tag, negotiable));
      if (firstOther === -1 || firstRw < firstOther) return 'rw';
    }
  }
  return match(languages, negotiable, fallback);
}

// ---------------------------------------------------------------------------
// Proxy (Next 16 export name)
// ---------------------------------------------------------------------------

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // --- Host canonicalization ----------------------------------------------
  // Stale domain aliases serve identical content and split ranking signals
  // across hosts. 308 (permanent, method-preserving) to the canonical host.
  // Explicit allowlist so tenant subdomains, workers.dev and localhost are
  // never touched. Page loads only: webhook senders and API callers often do
  // not follow a redirect on a POST, so /api/* and non-GET requests are served
  // in place on every host.
  const host = request.headers.get('host') ?? '';
  const isPageLoad =
    (request.method === 'GET' || request.method === 'HEAD') && !pathname.startsWith('/api/');
  if ((STALE_HOSTS.has(host) || host === RW_APEX) && isPageLoad) {
    const url = request.nextUrl.clone();
    url.protocol = 'https';
    url.host = host === RW_APEX ? RW_CANONICAL_HOST : CANONICAL_HOST;
    url.port = '';
    return NextResponse.redirect(url, 308);
  }
  const country = countryOfHost(host);

  // One id per request, honored if a load balancer already assigned one.
  const requestId = request.headers.get('x-request-id') ?? crypto.randomUUID();
  // Forward the id to route handlers / server components via request headers.
  const forwardHeaders = new Headers(request.headers);
  forwardHeaders.set('x-request-id', requestId);
  const passThrough = () => NextResponse.next({ request: { headers: forwardHeaders } });

  // Origin/Host check runs for every state-changing request, including API
  // routes. NextAuth's own endpoints handle CSRF via rotating tokens, so we
  // skip them here to avoid double-rejecting legitimate OAuth callbacks.
  if (!pathname.startsWith(apiAuthPrefix) && isOriginMismatch(request)) {
    return new NextResponse('Forbidden: cross-origin request blocked', {
      status: 403,
      headers: { 'X-Mw-Ran': '1', 'X-Request-Id': requestId },
    });
  }

  // Skip proxy for static files, API routes, and auth API
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith(apiAuthPrefix) ||
    pathname.startsWith('/api') ||
    pathname.includes('.')
  ) {
    const response = passThrough();
    response.headers.set('X-Request-Id', requestId);
    return response;
  }

  // --- Locale handling ---------------------------------------------------

  const pathnameHasLocale = locales.some(
    (locale) => pathname.startsWith(`/${locale}/`) || pathname === `/${locale}`
  );

  // Determine the locale (from URL, cookie, or Accept-Language)
  const locale = pathnameHasLocale
    ? locales.find(
        (l) => pathname.startsWith(`/${l}/`) || pathname === `/${l}`
      )!
    : getLocale(request, country);

  // If no locale in URL, redirect to add it
  if (!pathnameHasLocale) {
    request.nextUrl.pathname = `/${locale}${pathname}`;
    const response = NextResponse.redirect(request.nextUrl);

    response.cookies.set('NEXT_LOCALE', locale, {
      maxAge: 365 * 24 * 60 * 60,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
    });

    addSecurityHeaders(response, requestId, locale);
    return response;
  }

  // --- Country sites (databayt/mkan#158) ------------------------------------
  // www.mkan.sd and www.mkan.rw are one app. Everything below is host-driven; what changes
  // www.mkan.sd needs MKAN_RW_LIVE=1, so with the switch off Sudan is served exactly as before.
  const bareSearch = request.nextUrl.search;
  const rest = getPathWithoutLocale(pathname);
  const redirectTo = (target: URL | string, status: 307 | 308, persist?: string) => {
    const response = NextResponse.redirect(target, status);
    addSecurityHeaders(response, requestId, persist);
    return response;
  };

  // The internal Rwanda pages exist so the home page's ISR cache is keyed by path. They are never
  // an address: a direct hit goes to the public path (which the Rwanda host rewrites back).
  if (rest === `/${RW_INTERNAL_SEGMENT}` || rest.startsWith(`/${RW_INTERNAL_SEGMENT}/`)) {
    const url = request.nextUrl.clone();
    url.pathname = `/${locale}${rest.slice(RW_INTERNAL_SEGMENT.length + 1) || ''}`;
    return redirectTo(url, 308);
  }

  if (country === 'RW' && isPageLoad && /^\/travel(?:-host)?(?:\/|$)/.test(rest)) {
    // Intercity transport is Sudan's: the Rwanda site has no travel, send the visitor home.
    const url = request.nextUrl.clone();
    url.pathname = `/${locale}`;
    url.search = '';
    return redirectTo(url, 307);
  }

  if (country === 'SD' && rwLive() && isPageLoad && isRwOnlyPath(rest)) {
    // Rwanda-only pages (/k, /tt, /today, /find) live on www.mkan.rw. /find stays here when the
    // visitor carries this site's session or its anonymous agent cookie: that chat is the .sd cookie's.
    const holdsChat =
      rest.startsWith('/find') &&
      (request.cookies.has(SESSION_COOKIE) || request.cookies.has(AGENT_COOKIE));
    if (!holdsChat) {
      const target = COUNTRIES.RW.locales.includes(locale) ? locale : COUNTRIES.RW.defaultLocale;
      return redirectTo(`${COUNTRIES.RW.origin}/${target}${rest}${bareSearch}`, 307);
    }
  }

  // A language this host does not offer: the same path in the country default. Before the switch Sudan
  // still offers only its legacy three, so /fr is never a public page on www.mkan.sd.
  if (!offeredLocales(country).includes(locale)) {
    const target = COUNTRIES[country].defaultLocale;
    const url = request.nextUrl.clone();
    url.pathname = `/${target}${rest === '/' ? '' : rest}`;
    return redirectTo(url, 307, target);
  }

  // The Rwanda host's home and search render from internal pages with their own path.
  const internalPath =
    country === 'RW' && (rest === '/' || rest === '/search')
      ? `/${locale}/${RW_INTERNAL_SEGMENT}${rest === '/' ? '' : rest}`
      : null;
  const serve = () => {
    if (!internalPath) return passThrough();
    const url = request.nextUrl.clone();
    url.pathname = internalPath;
    return NextResponse.rewrite(url, { request: { headers: forwardHeaders } });
  };

  // --- Auth checking (runs only when locale is present) ------------------

  const path = getPathWithoutLocale(pathname);
  const session = await sessionState(request);
  const loggedIn = session === 'valid';
  // Every response from here on also expires a cookie this deployment cannot read.
  const done = (response: NextResponse) => (session === 'stale' ? expireStaleSession(response) : response);

  // Only (re)persist the locale cookie when the client's copy is missing or
  // different. A Set-Cookie header on every page response marks the response
  // uncacheable at the CDN, forcing each visit to origin compute — steady-state
  // visitors already carry the right cookie and should get cacheable pages.
  const cookieLocale = request.cookies.get('NEXT_LOCALE')?.value;
  const persistLocale = cookieLocale === locale ? undefined : locale;

  // Auth routes: if already logged in, redirect away from login/join pages.
  // Honor the callbackUrl the login flow carried (e.g. /host onboarding) so we
  // return the user where they were headed instead of the generic dashboard.
  // Only same-origin internal paths are accepted, to avoid an open redirect.
  if (isAuthRoute(path)) {
    if (loggedIn) {
      const callbackUrl = request.nextUrl.searchParams.get('callbackUrl');
      const isSafeInternalPath =
        !!callbackUrl &&
        callbackUrl.startsWith('/') &&
        !callbackUrl.startsWith('//') &&
        !callbackUrl.startsWith('/\\');
      const destination = isSafeInternalPath
        ? callbackUrl
        : `/${locale}${DEFAULT_LOGIN_REDIRECT}`;
      const response = NextResponse.redirect(
        new URL(destination, request.nextUrl.origin)
      );
      addSecurityHeaders(response, requestId, persistLocale);
      return done(response);
    }
    const response = serve();
    addSecurityHeaders(response, requestId, persistLocale);
    return done(response);
  }

  // Public routes: always accessible — unless the path also falls under a
  // protected prefix. "/host" and "/travel-host" are public landings, but
  // isPublicRoute's prefix expansion would otherwise open "/host/123/…" and
  // "/travel-host/123/…" (the whole operator area) to anonymous visitors.
  if (isPublicRoute(path) && !isProtectedRoute(path)) {
    const response = serve();
    addSecurityHeaders(response, requestId, persistLocale);
    return done(response);
  }

  // Protected routes: require session cookie.
  // NOTE: only redirect when the route is *explicitly* protected. Unknown
  // paths fall through so Next's not-found handler can render a 404 —
  // previously we redirected every non-public path to /login which hid
  // legitimate 404s behind an auth wall.
  if (!loggedIn && isProtectedRoute(path)) {
    const callbackUrl = encodeURIComponent(pathname);
    request.nextUrl.pathname = `/${locale}/login`;
    request.nextUrl.search = `?callbackUrl=${callbackUrl}`;
    const response = NextResponse.redirect(request.nextUrl);
    addSecurityHeaders(response, requestId, persistLocale);
    return done(response);
  }

  // Everything else (authenticated users on any route, anonymous users on
  // unknown paths, etc.) — let through so the app router can resolve.
  const response = serve();
  addSecurityHeaders(response, requestId, persistLocale);
  return done(response);
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)',
  ],
};
