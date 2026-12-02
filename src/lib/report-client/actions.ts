"use server"

import { headers } from "next/headers"

import { ReportConfigError } from "./config"
import { contextFromConfig, listMyReports, submitReportToService } from "./proxy"
import config from "./report.config"
import type { MineResult, SubmitResult } from "./schema"

/**
 * Server actions the dialog calls. Keys, identity and tenant are resolved here,
 * on the server; the browser only sends the report fields.
 */

async function clientIp(): Promise<string | undefined> {
  try {
    const h = await headers()
    return (
      h.get("cf-connecting-ip") ??
      h.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      undefined
    )
  } catch {
    return undefined
  }
}

export async function submitReport(input: unknown): Promise<SubmitResult> {
  try {
    const reporter = await config.getReporter()
    const ctx = contextFromConfig(config, { clientIp: await clientIp() })
    return await submitReportToService(ctx, input, reporter)
  } catch (error) {
    if (error instanceof ReportConfigError) {
      console.error(`[report] ${error.message}`)
      return { ok: false, error: "config" }
    }
    return { ok: false, error: "unavailable" }
  }
}

export async function myReports(): Promise<MineResult> {
  try {
    const reporter = await config.getReporter()
    if (!reporter?.id) return { ok: false, error: "signed-out" }
    return await listMyReports(contextFromConfig(config), reporter.id)
  } catch (error) {
    if (error instanceof ReportConfigError) {
      console.error(`[report] ${error.message}`)
      return { ok: false, error: "config" }
    }
    return { ok: false, error: "unavailable" }
  }
}
