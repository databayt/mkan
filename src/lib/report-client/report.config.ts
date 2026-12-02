import { auth } from "@/lib/auth"

import { defineReportConfig } from "./config"

/**
 * The one file the app edits. Everything else in the report block is updated by
 * `pnpm codebase update report-issue`; this stub is yours (local edits merge).
 *
 * Env (server only, never NEXT_PUBLIC_):
 *   REPORT_SERVICE_URL  https://report.databayt.org   (the report service)
 *   REPORT_APP_ID       your app id, e.g. "hogwarts"
 *   REPORT_APP_KEY      the key whose sha256 is in the service's APPS secret
 */
export default defineReportConfig({
  // Read your session here. null = anonymous.
  // Example (Auth.js):
  //   const session = await auth()
  //   if (!session?.user) return null
  //   return { id: session.user.id, email: session.user.email ?? undefined, role: session.user.role, tenantId: session.user.schoolId }
  async getReporter() {
    const session = await auth()
    if (!session?.user?.id) return null
    return {
      id: session.user.id,
      email: session.user.email ?? undefined,
      role: session.user.role,
      name: session.user.name ?? undefined,
    }
  },

  // Optional, for the Android app: resolve the reporter from `Authorization: Bearer ...`.
  // async resolveMobileReporter(request) {
  //   const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "")
  //   return token ? await verifyAppToken(token) : null
  // },
})
