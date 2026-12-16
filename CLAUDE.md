# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Mkan is a rental marketplace application connecting tenants with property managers, built with an Airbnb-inspired design. It's a full-stack Next.js 15 application using TypeScript, Prisma ORM with PostgreSQL, and NextAuth for authentication.

## Essential Commands

### Development
```bash
pnpm dev                # Start development server with Turbopack on port 3000
pnpm dev:kill           # Kill port 3000 and start dev server
pnpm build             # Build for production (runs prisma generate first)
pnpm start             # Start production server on port 3000
pnpm lint              # Run ESLint
```

### Database & Seeding
```bash
pnpm prisma generate       # Generate Prisma client
pnpm prisma migrate dev    # Run database migrations
pnpm prisma studio         # Open Prisma Studio GUI
pnpm prisma db push        # Push schema changes without creating migrations
pnpm prisma db pull        # Pull schema from existing database
# The catalogue is real homes only — there is no demo seed. The three real
# owners are re-seedable per host; the Airbnb homes come in via the CRM.
pnpm seed:heirs            # host 0001's real Port Sudan homes
pnpm seed:railway          # host 0002's real السكة حديد homes
pnpm seed:hussein          # host 0003's real homes
pnpm purge:synthetic       # delete generated listings (dry-run by default)
```

### Internationalization (i18n)
The application supports multiple languages with custom i18n implementation:
- **Supported locales**: English (en, LTR), Arabic (ar, RTL, default), Kinyarwanda (rw, LTR — "Ikinyarwanda", for Kigali), French (fr, LTR — "Français", for Kigali). Source of truth: `i18n.locales` / the `Locale` type in `config.ts` — never hardcode `"en" | "ar"`
- **Default locale**: Arabic (ar)
- Language files: `src/components/internationalization/{en,ar,rw,fr}.json` (rw and fr mirror en key-for-key)
- **rw specifics**: proxy picks rw only for an explicit `rw`/`rw-RW` Accept-Language (French browsers stay on the default); content translation treats rw as "always translate unless `canonicalLocale === 'rw'`" and reads `translation_cache` rows with `targetLanguage: 'rw'`; inline `{en, ar}` string maps need an `rw` entry (or fall back to en); `lang === "ar" ? … : …` ternaries correctly send rw down the LTR/English branch
- **fr specifics**: content translation treats fr like rw ("always translate unless `canonicalLocale === 'fr'`", `translation_cache` rows with `targetLanguage: 'fr'`; `pnpm i18n:backfill` also warms fr); inline `{en, ar, rw}` maps need an `fr` entry (French place names equal the English ones); `formatCurrency` writes `45 000 RWF` (fr-FR grouping, code after the number) and fr times are 24-hour; the Today note for fr is the French template (no stored column); docs read the English tree under the "not translated yet" notice; AI-written chat replies stay off for fr until `AGENT_WRITER_LOCALES` lists it (the cards and templated lines are French)
- **Money**: every listing price renders in `Listing.currency` (ISO 4217, default SDG; Kigali = RWF) via `formatCurrency(amount, locale, listing.currency)` in `src/lib/i18n/formatters.ts` — never print a listing price with a hardcoded "SDG"/"$". Card (Stripe) checkout is SDG-listing only; non-SDG listings use the manual rails (mobile money / bank transfer / cash)
- Middleware handles locale detection and automatic routing with locale prefix
- All non-API routes get locale prefix (e.g., `/en/dashboard`, `/ar/login`)
- Server components: `getDictionary(lang)`; client components: `useDictionary()` (context-first, safe anywhere)

#### i18n enforcement — build-gated, do not bypass
`pnpm i18n:check` (runs inside `pnpm build`) enforces three contracts:
1. **Key parity** — every dictionary key exists in en.json, ar.json, rw.json AND fr.json (`scripts/dev-i18n-sync.ts`)
2. **Enum-label coverage** — every user-facing Prisma enum value has a label in all four locales (same script)
3. **No hardcoded strings** — `scripts/i18n-scan-hardcoded.ts` (AST scan) fails the build on user-facing literals in JSX (text nodes, placeholder/alt/aria-label/title attrs, toast calls) above `scripts/i18n-hardcoded-baseline.json`

Rules for new UI text:
- Every user-facing string goes in the dictionary, rendered as `{dict?.ns?.key ?? "English fallback"}` — the `??` fallback behind a dict chain is house style and NOT flagged; a bare literal IS flagged and breaks the build
- Genuine exceptions (brand names, locale-neutral tokens): `// i18n-exempt` comment on/above the line, or `i18n-exempt-file` in a header comment for dev-only files
- Dynamic DB free-text (listing title/description, location, reviews) must pass through `localizeListing`/`localizeListings`/`getText` (`src/components/translation/localize.ts`); transport office/assembly names use their `nameAr` columns, cities use `cityLabel()` from `src/components/travel/city-names.ts`
- After ANY seed: `pnpm i18n:backfill`

## Architecture & Project Structure

### Core Technologies
- **Framework**: Next.js 15 with App Router and React 19
- **Database**: PostgreSQL with Prisma ORM
- **Authentication**: NextAuth v5 (beta) with Prisma adapter
- **Styling**: Tailwind CSS v4 with Radix UI components
- **State Management**: Redux Toolkit, Zustand, and React Context
- **Form Handling**: React Hook Form with Zod validation
- **File Uploads**: ImageKit integration with FilePond components
- **Rate Limiting**: Upstash Redis for API rate limiting
- **Error Tracking**: Sentry integration for production monitoring
- **Rich Text**: TipTap editor for content creation
- **Maps**: Leaflet and Mapbox GL for location services

### Directory Structure
```
src/
├── app/                  # Next.js App Router pages
│   ├── [lang]/          # Internationalized routes with locale parameter
│   ├── (auth)/          # Authentication pages (login, register, etc.)
│   ├── (dashboard)/     # Dashboard pages for managers/tenants
│   ├── (nondashboard)/  # Non-dashboard layout pages
│   ├── (site)/          # Public site pages
│   ├── host/            # Host-specific pages
│   ├── hosting/         # Hosting management pages
│   │   └── listings/editor/[id]/ # Listing editor with dynamic layout
│   └── api/             # API routes
│       ├── upload/      # File upload endpoints (ImageKit integration)
│       ├── auth/        # NextAuth API routes
│       ├── listings/    # Listing management APIs
│       └── health/      # Health check endpoint
├── components/          # React components
│   ├── ui/              # Shadcn UI components
│   ├── auth/            # Authentication components and utilities
│   ├── forms/           # Form components
│   ├── hosting/         # Hosting-related components
│   └── local/           # Internationalization components and utilities
├── lib/                 # Utility functions and configurations
│   ├── actions/         # Server actions (user-actions, application-actions)
│   ├── constants/       # App constants
│   ├── schemas.ts       # Zod validation schemas (property, application, settings)
│   ├── db.ts           # Database client
│   ├── imagekit.ts     # ImageKit configuration
│   ├── rate-limit.ts   # Upstash Redis rate limiting
│   └── sanitization.ts # Content sanitization utilities
├── hooks/              # Custom React hooks (auth-redirect, image-upload)
└── types/              # TypeScript type definitions
```

### Key Architectural Patterns

1. **Route Groups**: Uses Next.js route groups `(auth)`, `(dashboard)`, `(nondashboard)`, `(site)` for layout organization without affecting URL structure

2. **Authentication Flow**:
   - Configured in `auth.ts` (main config) and `auth.config.ts` (provider config)
   - Supports OAuth providers (Google, Facebook) and credential-based authentication
   - Two-factor authentication support with email verification
   - Role-based access control (ADMIN, USER, MANAGER, TENANT)
   - Uses NextAuth v5 (beta) with Prisma adapter and JWT strategy
   - Session tracking with `lastLogin` field for security auditing
   - Email verification required for credential-based logins
   - Secure cookie configuration with different settings per environment

3. **Database Schema**:
   - Uses Prisma with PostgreSQL
   - Schema defined in `prisma/schema.prisma`
   - Enums for UserRole, Highlight, Amenity, PropertyType, ApplicationStatus, PaymentStatus
   - Core models: User, Listing, Tenant, Application, Lease, Payment, Location
   - Support for authentication models (Account, Session, VerificationToken, etc.)

4. **Server Actions**: Located in `src/lib/actions/` for database operations

5. **Component Organization**:
   - Shadcn UI components in `src/components/ui/`
   - Feature-specific components grouped by domain
   - Shared components at root of components directory

### Path Aliases
- `@/*` → `./src/*` (for all source files)
- `@/auth` → `./auth` (for root-level auth.ts and auth.config.ts files)

## Important Configuration Notes

### Middleware & Security
- **Middleware** (`src/middleware.ts`) handles:
  - Locale detection and routing (adds locale prefix to all non-API routes)
  - Authentication checks for protected routes
  - Role-based access control (MANAGER, TENANT, ADMIN routes)
  - Rate limiting for API routes with tiered limits
  - CSRF protection for state-changing requests
  - Security headers (CSP, HSTS, X-Frame-Options, etc.)
- **Protected route groups**: `/dashboard`, `/managers`, `/tenants`, `/hosting`, `/host`
- **Security features**:
  - Production-only strict CSP and HSTS headers
  - Origin validation for non-GET requests
  - Rate limit headers in API responses
  - Secure cookie settings per environment

### Build Configuration
- **ESLint errors are ignored during builds** (`ignoreDuringBuilds: true`)
- **TypeScript errors are ignored during builds** (`ignoreBuildErrors: true`)
- These settings allow builds to complete with errors - use with caution
- Build process runs `prisma generate` automatically

### Image Domains
Configured to allow images from:
- images.unsplash.com, unsplash.com
- via.placeholder.com, picsum.photos
- ik.imagekit.io (ImageKit CDN)
- *.amazonaws.com, *.cloudfront.net (AWS)
- lh3.googleusercontent.com (Google)
- platform-lookaside.fbsbx.com (Facebook)

### Environment Variables
Required environment variables (see `.env.example`):
- `DATABASE_URL` - PostgreSQL connection string
- `NEXTAUTH_SECRET` - NextAuth secret
- `NEXTAUTH_URL` - Application URL
- OAuth provider credentials (if using OAuth)
- `NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY` - ImageKit public key
- `IMAGEKIT_PRIVATE_KEY` - ImageKit private key
- `NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT` - ImageKit URL endpoint
- `RESEND_API_KEY` - Resend API key for email service (optional)
- `EMAIL_FROM` - Email sender address (optional)
- `UPSTASH_REDIS_REST_URL` - Upstash Redis URL for rate limiting
- `UPSTASH_REDIS_REST_TOKEN` - Upstash Redis token
- `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` - Sentry configuration (optional)

## Development Workflow

1. **Before making changes**: Understand existing patterns by examining similar components/features
2. **Follow conventions**: Match existing code style, imports, and patterns
3. **Database changes**: Use Prisma migrations (`pnpm prisma migrate dev`)
4. **Type safety**: Project uses strict TypeScript - ensure proper typing
5. **Authentication**:
   - Use `auth()` from `@/auth` for server-side session checks
   - Use auth utilities in `src/components/auth/` for user operations
   - Protected routes configured in `src/middleware.ts`
6. **Forms**: Use React Hook Form with Zod schemas (see `src/lib/schemas.ts`)
   - Available schemas: propertySchema, applicationSchema, settingsSchema
   - Form validation includes property creation, applications, and user settings
7. **File Uploads**: Use ImageKit integration with FilePond components for image handling
   - Configuration in `src/lib/imagekit.ts`
   - Upload API routes in `src/app/api/upload/`
8. **Internationalization**:
   - All routes should work with locale prefix (e.g., `/en/`, `/ar/`)
   - Use the custom i18n system in `src/components/local/`
   - Use `useLocale()` hook for accessing current locale
   - Consider RTL layout for Arabic locale
9. **Rate Limiting**:
   - API routes use Upstash Redis for tiered rate limiting
   - Different limits for auth (10/min), upload (5/min), search (30/min), payment (5/min), general API (20/min)
   - Configured in `src/lib/rate-limit.ts` with fallback for development

## Testing
Currently no test framework is configured. Consider adding tests before major changes.

## Deployment Notes
- Production builds require all Prisma migrations to be applied
- Environment variables must be properly configured
- Uses Turbopack in development for faster builds