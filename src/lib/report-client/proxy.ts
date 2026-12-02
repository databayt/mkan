import { resolveServiceEnv, type ReportConfig, type ServiceEnv } from "./config"
import { buildServiceBody } from "./payload"
import {
  REPORT_LIMITS,
  REPORT_STATUSES,
  type MineResult,
  type MyReport,
  type ReportReporter,
  type ReportStatus,
  type SubmitResult,
  type UploadResult,
} from "./schema"

/**
 * Server-only request shaping for the report service (services/report, API v1).
 * The key never leaves this layer. `fetch` is injectable so it tests offline.
 */

export interface ServiceContext {
  env: ServiceEnv
  fetch?: typeof fetch
  /** The visitor's IP, forwarded as x-forwarded-for so the service rate-limits people, not your server. */
  clientIp?: string
  timeoutMs?: number
}

export function contextFromConfig(
  config: ReportConfig,
  extra: Omit<ServiceContext, "env"> = {}
): ServiceContext {
  return { env: resolveServiceEnv(config), ...extra }
}

export function serviceHeaders(ctx: ServiceContext, json: boolean): Headers {
  const h = new Headers()
  h.set("x-app-id", ctx.env.appId)
  h.set("x-app-key", ctx.env.appKey)
  if (json) h.set("content-type", "application/json")
  if (ctx.clientIp) h.set("x-forwarded-for", ctx.clientIp)
  return h
}

async function call(
  ctx: ServiceContext,
  path: string,
  init: { method: string; body?: BodyInit; json?: boolean }
): Promise<Response> {
  const doFetch = ctx.fetch ?? fetch
  return doFetch(`${ctx.env.url}${path}`, {
    method: init.method,
    headers: serviceHeaders(ctx, Boolean(init.json)),
    body: init.body,
    cache: "no-store",
    signal: AbortSignal.timeout(ctx.timeoutMs ?? 15_000),
  })
}

/** 401/403 mean the app id/key/origin is wrong: an integration error, loud in the server log, `config` to the caller. */
function failure(res: Response): "invalid" | "config" | "unavailable" {
  if (res.status === 401 || res.status === 403) {
    console.error(`[report] the service rejected this app's credentials (${res.status})`)
    return "config"
  }
  if (res.status === 400 || res.status === 422) return "invalid"
  return "unavailable"
}

export async function submitReportToService(
  ctx: ServiceContext,
  raw: unknown,
  reporter: ReportReporter | null
): Promise<SubmitResult> {
  const body = buildServiceBody(raw, reporter)
  if (!body) return { ok: false, error: "invalid" }
  try {
    const res = await call(ctx, "/v1/reports", {
      method: "POST",
      body: JSON.stringify(body),
      json: true,
    })
    if (!res.ok) return { ok: false, error: failure(res) }
    const data = (await res.json()) as {
      ref?: unknown
      status?: unknown
      issue?: { number?: unknown; url?: unknown }
    }
    if (typeof data.ref !== "string" || !data.ref) {
      return { ok: false, error: "unavailable" }
    }
    // Only a real issue number is ever shown as one.
    const issue =
      data.status === "filed" &&
      typeof data.issue?.number === "number" &&
      typeof data.issue.url === "string"
        ? { number: data.issue.number, url: data.issue.url }
        : undefined
    return {
      ok: true,
      ref: data.ref,
      status: issue ? "filed" : "received",
      ...(issue ? { issue } : {}),
    }
  } catch {
    return { ok: false, error: "unavailable" }
  }
}

function isStatus(v: unknown): v is ReportStatus {
  return (REPORT_STATUSES as readonly string[]).includes(v as string)
}

export async function listMyReports(
  ctx: ServiceContext,
  reporterId: string
): Promise<MineResult> {
  try {
    const res = await call(
      ctx,
      `/v1/reports/mine?reporter=${encodeURIComponent(reporterId)}`,
      { method: "GET" }
    )
    if (!res.ok) return { ok: false, error: failure(res) }
    const data = (await res.json()) as { reports?: Record<string, unknown>[] }
    const reports: MyReport[] = (data.reports ?? [])
      .filter((r) => typeof r.ref === "string")
      .map((r) => ({
        ref: r.ref as string,
        title: typeof r.title === "string" ? r.title : "",
        status: isStatus(r.status) ? r.status : "open",
        kind: typeof r.kind === "string" ? r.kind : "bug",
        updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : "",
        ...(typeof r.issueUrl === "string" ? { issueUrl: r.issueUrl } : {}),
      }))
    return { ok: true, reports }
  } catch {
    return { ok: false, error: "unavailable" }
  }
}

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"]
const AUDIO_TYPES = ["audio/webm", "audio/mp4", "audio/m4a", "audio/x-m4a"]

/** Pre-check the claimed type/size so an obviously bad file never costs a round trip (the service sniffs for real). */
export function checkUpload(file: { type: string; size: number }):
  | { ok: true }
  | { ok: false; error: "too-large" | "unsupported" } {
  const type = file.type.split(";")[0]?.trim().toLowerCase() ?? ""
  if (IMAGE_TYPES.includes(type)) {
    return file.size <= REPORT_LIMITS.image.maxBytes
      ? { ok: true }
      : { ok: false, error: "too-large" }
  }
  if (AUDIO_TYPES.includes(type)) {
    return file.size <= REPORT_LIMITS.audio.maxBytes
      ? { ok: true }
      : { ok: false, error: "too-large" }
  }
  return { ok: false, error: "unsupported" }
}

export async function uploadToService(
  ctx: ServiceContext,
  file: Blob,
  filename = "upload"
): Promise<UploadResult> {
  const checked = checkUpload(file)
  if (!checked.ok) return checked
  try {
    const form = new FormData()
    form.set("file", file, filename)
    const res = await call(ctx, "/v1/uploads", { method: "POST", body: form })
    if (!res.ok) {
      if (res.status === 413) return { ok: false, error: "too-large" }
      if (res.status === 415) return { ok: false, error: "unsupported" }
      return { ok: false, error: failure(res) }
    }
    const data = (await res.json()) as { key?: unknown }
    return typeof data.key === "string" && data.key
      ? { ok: true, key: data.key }
      : { ok: false, error: "unavailable" }
  } catch {
    return { ok: false, error: "unavailable" }
  }
}
