import { ReportConfigError, type ReportConfig } from "./config"
import {
  contextFromConfig,
  listMyReports,
  submitReportToService,
  uploadToService,
  type ServiceContext,
} from "./proxy"
import defaultConfig from "./report.config"
import { REPORT_LIMITS, type ReportReporter } from "./schema"

/**
 * Route-handler helpers. They keep the service key on the server for the two
 * things a Server Action cannot do: multipart uploads from the browser, and
 * the Android app.
 *
 *   app/api/report/upload/route.ts  ->  export const POST = createReportUploadRoute()
 *   app/api/report/route.ts         ->  export const { GET, POST } = createMobileReportRoute()
 */

export interface RouteOptions {
  /** Defaults to ./report.config. */
  config?: ReportConfig
  /** Test hook. */
  fetch?: typeof fetch
  /** Extra ceiling on the request body, in bytes. Default: the audio limit + 64 KB. */
  maxBytes?: number
}

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  })
}

function ipOf(request: Request): string | undefined {
  return (
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    undefined
  )
}

function ctxFor(request: Request, opts: RouteOptions): ServiceContext {
  return contextFromConfig(opts.config ?? defaultConfig, {
    clientIp: ipOf(request),
    fetch: opts.fetch,
  })
}

const STATUS = {
  invalid: 422,
  unavailable: 502,
  config: 500,
  unauthorized: 401,
  "too-large": 413,
  unsupported: 415,
  "signed-out": 401,
} as const

async function handleUpload(request: Request, opts: RouteOptions) {
  const limit = opts.maxBytes ?? REPORT_LIMITS.audio.maxBytes + 64 * 1024
  const declared = Number(request.headers.get("content-length") ?? 0)
  if (declared > limit) return json({ error: "too-large" }, 413)
  let file: FormDataEntryValue | null
  try {
    file = (await request.formData()).get("file")
  } catch {
    return json({ error: "invalid" }, 422)
  }
  if (!(file instanceof Blob)) return json({ error: "invalid" }, 422)
  const result = await uploadToService(
    ctxFor(request, opts),
    file,
    file instanceof File ? file.name : "upload"
  )
  return result.ok ? json({ key: result.key }, 201) : json({ error: result.error }, STATUS[result.error])
}

/** POST multipart `file` -> `{ key }`. The dialog uploads the screenshot and the voice note here. */
export function createReportUploadRoute(opts: RouteOptions = {}) {
  return async function POST(request: Request): Promise<Response> {
    try {
      return await handleUpload(request, opts)
    } catch (error) {
      if (error instanceof ReportConfigError) {
        console.error(`[report] ${error.message}`)
        return json({ error: "config" }, 500)
      }
      return json({ error: "unavailable" }, 502)
    }
  }
}

export interface MobileRouteOptions extends RouteOptions {
  /** Accept reports with no bearer identity (a login screen cannot sign in). Default false. */
  allowAnonymous?: boolean
}

/**
 * For the Android app. Identity comes only from the app's `resolveMobileReporter`
 * callback (bearer token), never from the body.
 *   POST application/json         -> the same submission the web dialog sends -> `{ ref, status, issue? }`
 *   POST multipart/form-data file -> `{ key }` (screenshot / voice note)
 *   GET                           -> `{ reports: [...] }` the caller's own reports
 */
export function createMobileReportRoute(opts: MobileRouteOptions = {}) {
  const config = opts.config ?? defaultConfig

  async function reporterOf(request: Request): Promise<ReportReporter | null> {
    return (await config.resolveMobileReporter?.(request)) ?? null
  }

  async function POST(request: Request): Promise<Response> {
    try {
      const reporter = await reporterOf(request)
      if (!reporter && !opts.allowAnonymous) return json({ error: "unauthorized" }, 401)

      if ((request.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
        return await handleUpload(request, opts)
      }
      let raw: unknown
      try {
        raw = await request.json()
      } catch {
        return json({ error: "invalid" }, 422)
      }
      const result = await submitReportToService(ctxFor(request, opts), raw, reporter)
      if (!result.ok) return json({ error: result.error }, STATUS[result.error])
      const { ok: _ok, ...body } = result
      return json(body)
    } catch (error) {
      if (error instanceof ReportConfigError) {
        console.error(`[report] ${error.message}`)
        return json({ error: "config" }, 500)
      }
      return json({ error: "unavailable" }, 502)
    }
  }

  async function GET(request: Request): Promise<Response> {
    try {
      const reporter = await reporterOf(request)
      if (!reporter?.id) return json({ error: "unauthorized" }, 401)
      const result = await listMyReports(ctxFor(request, opts), reporter.id)
      return result.ok
        ? json({ reports: result.reports })
        : json({ error: result.error }, STATUS[result.error])
    } catch (error) {
      if (error instanceof ReportConfigError) {
        console.error(`[report] ${error.message}`)
        return json({ error: "config" }, 500)
      }
      return json({ error: "unavailable" }, 502)
    }
  }

  return { GET, POST }
}
