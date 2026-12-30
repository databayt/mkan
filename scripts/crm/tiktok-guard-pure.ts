/**
 * Bounds for the TikTok jobs — pure, so a test can run them. The runners are tiktok-upload.ts,
 * tiktok-inbox.ts, tiktok-browser.ts and tiktok-post.ts.
 *
 * 2026-12-13/14: the evening slot ran into its 90-minute cap and was killed (exit 143) because two
 * renders in a row each waited out the 30-minute pipeline timeout on a Vision reader that was down;
 * and a killed job left its browser tab open. Every wait now has a number, and a tab has an owner.
 */

/** Minutes from an env value; a missing, non-numeric or under-`min` value falls back to `def`. */
export function envMinutes(raw: string | undefined, def: number, min = 1): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= min ? n : def;
}

/** Thrown by withDeadline: the step is abandoned, nothing it started is assumed to have finished. */
export class DeadlineError extends Error {}

/** The promise, or a DeadlineError after `ms`. The timer never keeps the process alive. */
export function withDeadline<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DeadlineError(`${label} did not finish in ${Math.max(1, Math.round(ms / 60_000))} min — stopped`)), ms);
    timer.unref?.();
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/**
 * Apple Vision could not start its text reader (CoreML/ANE: `e5rtError(… call failed, 13)`, or the
 * Swift tool's own "text read failed"). A render that dies of this is worth one more try, later; a
 * render that dies of anything else is not.
 */
export function isVisionFailure(text: string): boolean {
  return /text read failed|e5rt|CRImageReaderError|unread \(/i.test(text);
}

/** ffmpeg's lines when the program reading its pipe has gone: the symptom, never the cause. */
const PIPE_ECHO = /Broken pipe|Last message repeated|Task finished with error|Terminating thread|Error writing trailer|Error closing file|Error muxing|Error submitting a packet/;

/**
 * What to keep of a failed render pipeline's stderr. When the middle program (mkan-video) dies, ffmpeg
 * writes its Broken pipe lines after it, so the last three lines named only the echo: the Vision error
 * was cut off, no retry fired, and the home was REJECTED (12-22 → 12-30).
 */
export function pipelineError(stderr: string): string {
  const lines = stderr.trim().split('\n').map((l) => l.trim()).filter(Boolean);
  const tool = lines.filter((l) => l.startsWith('mkan-video:'));
  const said = lines.filter((l) => !PIPE_ECHO.test(l));
  const kept = tool.length ? tool : said.length ? said : lines;
  return kept.slice(-3).join(' | ');
}

/** A render may start only while the process has the time for one more: `elapsed + typical` within the budget. */
export function mayStartRender(elapsedMs: number, budgetMs: number, typicalMs: number): boolean {
  return elapsedMs + typicalMs <= budgetMs;
}

/** One tab a TikTok job opened: the Chrome target, who opened it, when. */
export interface TabEntry {
  targetId: string;
  pid: number;
  at: number;
}

/**
 * Tabs nobody owns any more: the opener's process is gone (a kill, a crash, a TERM that skipped its
 * finally), or the tab is older than any job may run. A live opener's tab is never listed, so the
 * upload and the inbox pass can never close each other's page.
 */
export function staleTabs(entries: readonly TabEntry[], alive: (pid: number) => boolean, now: number, maxAgeMs: number): TabEntry[] {
  return entries.filter((e) => !alive(e.pid) || now - e.at > maxAgeMs);
}

/** The registry after a tab joined: one row per target id, and rows without a usable shape dropped. */
export function withTab(entries: readonly TabEntry[], tab: TabEntry): TabEntry[] {
  return [...entries.filter((e) => e.targetId !== tab.targetId && typeof e.targetId === 'string' && Number.isFinite(e.pid)), tab];
}

/** The registry after tabs left. */
export function withoutTabs(entries: readonly TabEntry[], targetIds: readonly string[]): TabEntry[] {
  const gone = new Set(targetIds);
  return entries.filter((e) => !gone.has(e.targetId));
}
