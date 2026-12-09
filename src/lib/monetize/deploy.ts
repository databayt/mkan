import "server-only";
/**
 * Reads the deploy state (deploy-pure.ts): the running build's commit against GitHub's main. databayt/mkan is
 * public, so the compare call needs no token; the answer is kept 10 minutes per instance (the page is
 * force-dynamic and an admin refreshes it every minute), and a failed call shows the stamp alone.
 */
import { deployState, parseBuildSha, parseCompare, type DeployState } from "./deploy-pure";

const TTL_MS = 10 * 60_000;
let cached: { at: number; sha: string | null; state: DeployState } | null = null;

export async function loadDeployState(now = Date.now()): Promise<DeployState> {
  const build = parseBuildSha(process.env.BUILD_SHA);
  const sha = build?.sha ?? null;
  if (cached && cached.sha === sha && now - cached.at < TTL_MS) return cached.state;
  let compare: ReturnType<typeof parseCompare> = null;
  if (build) {
    try {
      const res = await fetch(`https://api.github.com/repos/databayt/mkan/compare/${build.sha}...main`, {
        headers: { Accept: "application/vnd.github+json", "User-Agent": "mkan-monetize" },
        signal: AbortSignal.timeout(4_000),
        cache: "no-store",
      });
      if (res.ok) compare = parseCompare(await res.json());
    } catch {
      // Offline or rate-limited: the stamp alone.
    }
  }
  const state = deployState(build, compare);
  // A failed compare is retried in a minute, not held for ten.
  cached = { at: compare || !build ? now : now - TTL_MS + 60_000, sha, state };
  return state;
}
