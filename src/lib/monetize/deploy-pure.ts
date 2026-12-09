/**
 * "Prod behind main" (2026-12-09, #130): which commit the running build came from (BUILD_SHA, baked by
 * scripts/deploy-cloudflare.sh and read by /api/health too) and how far main has moved since. Pure parsing;
 * the fetch is deploy.ts.
 */
export interface BuildSha {
  sha: string;
  /** Built from a working tree with uncommitted changes (deploy-cloudflare.sh appends "-dirty"). */
  dirty: boolean;
}

/** `7abc123` or `7abc123-dirty`; anything else (unset, "dev", empty) is no build stamp. */
export function parseBuildSha(raw: string | undefined | null): BuildSha | null {
  const m = /^([0-9a-f]{7,40})(-dirty)?$/i.exec((raw ?? "").trim());
  return m ? { sha: m[1]!.toLowerCase(), dirty: !!m[2] } : null;
}

export interface DeployState {
  sha: string | null;
  dirty: boolean;
  /** Commits on main that the running build does not have; null when main could not be compared. */
  behindBy: number | null;
  /** When the deployed commit was committed (ISO), when GitHub told us. */
  deployedAt: string | null;
}

/** GitHub's compare answer for `<sha>...main`: ahead_by = how many commits main has on top of the build. */
export function parseCompare(json: unknown): { behindBy: number; deployedAt: string | null } | null {
  const o = (json && typeof json === "object" ? json : null) as { ahead_by?: unknown; base_commit?: { commit?: { committer?: { date?: unknown } } } } | null;
  if (!o || typeof o.ahead_by !== "number" || !Number.isFinite(o.ahead_by) || o.ahead_by < 0) return null;
  const date = o.base_commit?.commit?.committer?.date;
  return { behindBy: o.ahead_by, deployedAt: typeof date === "string" ? date : null };
}

/** The state to show: the stamp, with the comparison when there is one. */
export function deployState(build: BuildSha | null, compare: { behindBy: number; deployedAt: string | null } | null): DeployState {
  return { sha: build?.sha.slice(0, 7) ?? null, dirty: build?.dirty ?? false, behindBy: compare?.behindBy ?? null, deployedAt: compare?.deployedAt ?? null };
}
