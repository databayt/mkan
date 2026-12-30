import { describe, expect, it, vi } from "vitest";
import {
  DeadlineError,
  envMinutes,
  isVisionFailure, pipelineError,
  mayStartRender,
  staleTabs,
  withDeadline,
  withTab,
  withoutTabs,
} from "../../scripts/crm/tiktok-guard-pure";

describe("envMinutes", () => {
  it("takes a number at or over the minimum, else the default", () => {
    expect(envMinutes("20", 45, 5)).toBe(20);
    expect(envMinutes("2", 45, 5)).toBe(45);
    expect(envMinutes("abc", 45, 5)).toBe(45);
    expect(envMinutes(undefined, 45, 5)).toBe(45);
    expect(envMinutes("", 45, 5)).toBe(45);
  });
});

describe("withDeadline", () => {
  it("passes a result through", async () => {
    await expect(withDeadline(Promise.resolve(7), 1000, "x")).resolves.toBe(7);
  });
  it("rejects with a DeadlineError that names the step, when the work never settles", async () => {
    vi.useFakeTimers();
    const p = withDeadline(new Promise(() => {}), 30 * 60_000, "K7398");
    const seen = expect(p).rejects.toThrow(/K7398 did not finish in 30 min/);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    await seen;
    await expect(p).rejects.toBeInstanceOf(DeadlineError);
    vi.useRealTimers();
  });
  it("passes the work's own error through", async () => {
    await expect(withDeadline(Promise.reject(new Error("boom")), 1000, "x")).rejects.toThrow("boom");
  });
});

describe("isVisionFailure", () => {
  it("knows the 12-13 e5rt failure and the tool's own message", () => {
    expect(isVisionFailure('video step failed: measure: frame 120 unread (text read failed: e5rtError("e5rt_execution_stream_operation_create_precompiled_compute_operation_with_options call failed", 13))')).toBe(true);
    expect(isVisionFailure("text read failed on the first 3 frames — Vision is not reading")).toBe(true);
  });
  it("does not retry a render that failed for another reason", () => {
    expect(isVisionFailure("the fill is not clean enough: 1925668 px")).toBe(false);
    expect(isVisionFailure("only 3 GiB free (floor 4)")).toBe(false);
  });
});

describe("mayStartRender", () => {
  it("starts while a typical render still fits, stops when it would not", () => {
    const min = 60_000;
    expect(mayStartRender(0, 40 * min, 16 * min)).toBe(true);
    expect(mayStartRender(24 * min, 40 * min, 16 * min)).toBe(true);
    expect(mayStartRender(25 * min, 40 * min, 16 * min)).toBe(false);
  });
});

describe("tab registry", () => {
  const now = 1_000_000_000;
  const tabs = [
    { targetId: "upload", pid: 100, at: now - 60_000 },
    { targetId: "inbox", pid: 200, at: now - 60_000 },
    { targetId: "orphan", pid: 300, at: now - 60_000 },
    { targetId: "ancient", pid: 100, at: now - 4 * 3_600_000 },
  ];
  it("lists only tabs whose opener is gone or that outlived any job", () => {
    const live = new Set([100, 200]);
    const stale = staleTabs(tabs, (pid) => live.has(pid), now, 3 * 3_600_000).map((t) => t.targetId);
    expect(stale).toEqual(["orphan", "ancient"]);
  });
  it("never lists a live job's tab, so upload and inbox cannot close each other's", () => {
    const stale = staleTabs(tabs.slice(0, 2), () => true, now, 3 * 3_600_000);
    expect(stale).toEqual([]);
  });
  it("adds and removes tabs by target id", () => {
    const added = withTab(tabs, { targetId: "upload", pid: 101, at: now });
    expect(added.filter((t) => t.targetId === "upload")).toEqual([{ targetId: "upload", pid: 101, at: now }]);
    expect(withoutTabs(added, ["upload", "inbox"]).map((t) => t.targetId)).toEqual(["orphan", "ancient"]);
  });
});

describe('a failed render pipeline keeps its cause', () => {
  // The real stderr of K7667, reproduced 2026-12-31.
  const stderr = [
    'measure: frame 20 unread (text read failed: e5rtError("e5rt_execution_stream_operation_create_precompiled_compute_operation_with_options call failed", 13))',
    'mkan-video: text read failed on the first 3 frames — Vision is not reading (text read failed: e5rtError("…", 13))',
    '[vost#0:0/rawvideo @ 0x1] Error submitting a packet to the muxer: Broken pipe',
    '    Last message repeated 1 times',
    '[out#0/rawvideo @ 0x2] Error muxing a packet',
    '[out#0/rawvideo @ 0x2] Task finished with error: Broken pipe',
    '[out#0/rawvideo @ 0x2] Terminating thread with error: Broken pipe',
    '[out#0/rawvideo @ 0x2] Error writing trailer: Broken pipe',
    '[out#0/rawvideo @ 0x2] Error closing file: Broken pipe',
  ].join('\n');

  it("names the tool's error, not ffmpeg's echo, so the Vision retry fires", () => {
    const why = pipelineError(stderr);
    expect(why).toContain('mkan-video: text read failed');
    expect(why).not.toContain('Broken pipe');
    expect(isVisionFailure(why)).toBe(true);
  });

  it('keeps a plain ffmpeg error, and the echo when there is nothing else', () => {
    expect(pipelineError('a.mp4: No such file or directory\n')).toBe('a.mp4: No such file or directory');
    expect(pipelineError('Error closing file: Broken pipe')).toBe('Error closing file: Broken pipe');
  });
});
