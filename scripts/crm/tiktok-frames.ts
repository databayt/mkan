/**
 * The still moments of a video, cut like photographs (photo-frames.py judged by photo-eye.swift): no people, no words,
 * no title cards. Free and on this Mac, a few seconds a home. `pnpm tt:photos` builds a home's gallery from them and
 * `tt:web` takes a video's poster from them: until 2026-12-23 that was second 1 of the video, often the presenter's face.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const PHOTO_PY = join(__dirname, '.data', 'home-photos-venv', 'bin', 'python');
const EYE_SRC = join(__dirname, 'photo-eye.swift');
const EYE_BIN = join(__dirname, '.data', 'bin', 'photo-eye');

/** Compiled on first use, and again when its source is newer. */
export function photoEye(): string {
  if (!existsSync(EYE_BIN) || statSync(EYE_BIN).mtimeMs < statSync(EYE_SRC).mtimeMs) {
    mkdirSync(dirname(EYE_BIN), { recursive: true });
    const tmp = `${EYE_BIN}.${process.pid}`;
    execFileSync('swiftc', ['-O', EYE_SRC, '-o', tmp], { stdio: 'pipe' });
    renameSync(tmp, EYE_BIN);
  }
  return EYE_BIN;
}

export interface FrameView { n: number; t: number; file: string; wide: boolean; score: number }
export interface Frames { error?: string; frames?: number; people?: number; cards?: number; words?: number; views: FrameView[] }

/** `video` is a file or a public URL. The pictures are written to `dir`. */
export function frameViews(video: string, dir: string): Frames {
  mkdirSync(dir, { recursive: true });
  const out = execFileSync('nice', [PHOTO_PY, join(__dirname, 'photo-frames.py'), video, dir, `--eye=${photoEye()}`], {
    encoding: 'utf8', timeout: 300_000, maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  });
  return JSON.parse(out.trim().split('\n').pop()!) as Frames;
}

/** The best-looking moment, or null when no frame is free of people and words: then the home shows no picture. */
export function bestFrame(video: string, dir: string): string | null {
  return [...frameViews(video, dir).views].sort((a, b) => b.score - a.score)[0]?.file ?? null;
}
