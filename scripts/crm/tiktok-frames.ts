/**
 * The still moments of a video, cut like photographs (photo-frames.py; photo-eye.swift judges, photo-fill.swift paints captions out): no people, no words,
 * no title cards. Free and on this Mac, a few seconds a home. `pnpm tt:photos` builds a home's gallery from them and
 * `tt:web` takes a video's poster from them: until 2026-12-23 that was second 1 of the video, often the presenter's face.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const PHOTO_PY = join(__dirname, '.data', 'home-photos-venv', 'bin', 'python');
const LAMA = join(__dirname, '.data', 'models', 'LaMa.mlmodelc'); // install-lama.sh

/** A Swift tool of this folder, compiled on first use and again when a source is newer. */
function tool(name: string, sources: string[], args: string[] = []): string {
  const bin = join(__dirname, '.data', 'bin', name);
  const src = sources.map((f) => join(__dirname, f));
  if (!existsSync(bin) || src.some((f) => statSync(bin).mtimeMs < statSync(f).mtimeMs)) {
    mkdirSync(dirname(bin), { recursive: true });
    const tmp = `${bin}.${process.pid}`;
    execFileSync('swiftc', ['-O', ...args, ...src, '-o', tmp], { stdio: 'pipe' });
    renameSync(tmp, bin);
  }
  return bin;
}
export const photoEye = (): string => tool('photo-eye', ['photo-eye.swift']);
/** Captions are painted out only where the model is installed: without it those moments are left out. */
const fillArgs = (): string[] => (existsSync(LAMA) ? [`--fill=${tool('photo-fill', ['photo-fill.swift', 'video/Lama.swift'], ['-parse-as-library'])}`, `--lama=${LAMA}`] : []);

export interface FrameView { n: number; t: number; file: string; wide: boolean; filled: boolean; score: number }
export interface Frames { error?: string; frames?: number; people?: number; cards?: number; words?: number; views: FrameView[] }

/** `video` is a file or a public URL. The pictures are written to `dir`. */
export function frameViews(video: string, dir: string): Frames {
  mkdirSync(dir, { recursive: true });
  const out = execFileSync('nice', [PHOTO_PY, join(__dirname, 'photo-frames.py'), video, dir, `--eye=${photoEye()}`, ...fillArgs()], {
    encoding: 'utf8', timeout: 600_000, maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  });
  return JSON.parse(out.trim().split('\n').pop()!) as Frames;
}

/** The best-looking moment, or null when no frame is free of people and words: then the home shows no picture. */
export function bestFrame(video: string, dir: string): string | null {
  return [...frameViews(video, dir).views].sort((a, b) => b.score - a.score)[0]?.file ?? null;
}
