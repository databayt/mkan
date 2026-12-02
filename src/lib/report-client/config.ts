import type { ReportReporter } from "./schema"

/**
 * What the app tells the block, once, in `report.config.ts`.
 * Secrets stay on the server: the browser only ever talks to the app's own
 * server action and route handlers.
 */
export interface ReportConfig {
  /**
   * Who is reporting right now (server side: read your session here).
   * Return null for an anonymous visitor. `tenantId` goes to the service as-is
   * (hogwarts: the schoolId). Called from the `submitReport` / `myReports` actions.
   */
  getReporter: () => Promise<ReportReporter | null> | ReportReporter | null
  /**
   * Android / API clients: resolve the reporter from the request's
   * `Authorization: Bearer ...` header. Only used by `createMobileReportRoute()`.
   */
  resolveMobileReporter?: (
    request: Request
  ) => Promise<ReportReporter | null> | ReportReporter | null
  /** Override the env defaults (rare: tests, multi-service setups). */
  serviceUrl?: string
  appId?: string
  appKey?: string
}

export interface ServiceEnv {
  /** No trailing slash. */
  url: string
  appId: string
  appKey: string
}

export class ReportConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ReportConfigError"
  }
}

/** Identity function with a runtime shape check, so a bad config fails at import, not at the first report. */
export function defineReportConfig(config: ReportConfig): ReportConfig {
  if (!config || typeof config.getReporter !== "function") {
    throw new ReportConfigError("report.config: getReporter must be a function")
  }
  if (
    config.resolveMobileReporter !== undefined &&
    typeof config.resolveMobileReporter !== "function"
  ) {
    throw new ReportConfigError(
      "report.config: resolveMobileReporter must be a function"
    )
  }
  return config
}

/** A newline pasted into an env value is the classic silent breakage: trim every read. */
const read = (v: string | undefined) => v?.trim() || undefined

/**
 * REPORT_SERVICE_URL, REPORT_APP_ID, REPORT_APP_KEY (config fields win).
 * Throws ReportConfigError naming everything that is missing or malformed.
 */
export function resolveServiceEnv(
  config: Pick<ReportConfig, "serviceUrl" | "appId" | "appKey"> = {},
  env: Record<string, string | undefined> = process.env
): ServiceEnv {
  const url = read(config.serviceUrl) ?? read(env.REPORT_SERVICE_URL)
  const appId = read(config.appId) ?? read(env.REPORT_APP_ID)
  const appKey = read(config.appKey) ?? read(env.REPORT_APP_KEY)

  const problems: string[] = []
  if (!url) problems.push("REPORT_SERVICE_URL is not set")
  if (!appId) problems.push("REPORT_APP_ID is not set")
  if (!appKey) problems.push("REPORT_APP_KEY is not set")

  let clean = ""
  if (url) {
    try {
      const u = new URL(url)
      const local = u.hostname === "localhost" || u.hostname === "127.0.0.1"
      if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) {
        problems.push("REPORT_SERVICE_URL must be https (http only for localhost)")
      }
      clean = `${u.origin}${u.pathname}`.replace(/\/+$/, "")
    } catch {
      problems.push("REPORT_SERVICE_URL is not a valid URL")
    }
  }

  if (problems.length) {
    throw new ReportConfigError(`report service: ${problems.join("; ")}`)
  }
  return { url: clean, appId: appId as string, appKey: appKey as string }
}
