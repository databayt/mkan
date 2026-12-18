/**
 * Apple Vision's text reader (ocr-frames.swift), shared by the TikTok page's remaster (tiktok-post.ts) and the
 * home photos (tiktok-photos.ts). Moved out of tiktok-post.ts as it was: that file runs its command on import.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fillUnreadFrames, type TextBox } from './tiktok-post-pure';

/** Apple Vision text boxes (ocr-frames.swift --boxes), compiled once into the data dir — the same binary the TikTok lane reads with. */
const OCR_SRC = join(__dirname, 'ocr-frames.swift');
export const OCR_BIN = join(__dirname, '.data', 'bin', 'ocr-frames');

export const firstLine = (e: unknown): string => String((e as { stderr?: string }).stderr || (e as Error).message).trim().split('\n')[0]!.slice(0, 160);

/** The reader's binary, compiled when it is missing or older than its source. */
export function ocrBin(): string {
  if (!existsSync(OCR_BIN) || statSync(OCR_BIN).mtimeMs < statSync(OCR_SRC).mtimeMs) {
    mkdirSync(dirname(OCR_BIN), { recursive: true });
    const tmp = `${OCR_BIN}.${process.pid}`;
    execFileSync('swiftc', ['-O', OCR_SRC, '-o', tmp], { stdio: 'pipe' });
    renameSync(tmp, OCR_BIN);
  }
  return OCR_BIN;
}

/** Where Vision sees text on each image. Throws when it cannot read one — the callers fail closed. */
export function ocrBoxes(images: string[]): TextBox[][] {
  ocrBin();
  const run = (paths: string[], timeout: number): Record<string, TextBox[]> =>
    JSON.parse(execFileSync(OCR_BIN, ['--boxes', ...paths], { encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024 })) as Record<string, TextBox[]>;
  let out: Record<string, TextBox[]>;
  try {
    out = run(images, 600_000);
  } catch (e) {
    // A timeout (ETIMEDOUT) or a Vision start failure: once more, with twice the time.
    console.log(`  … text read failed (${firstLine(e)}) — once more, longer`);
    try {
      out = run(images, 1_200_000);
    } catch {
      // Still failing: read frame by frame; a single unreadable frame is skipped (the nearest
      // frame stands in), two or more fail the render (fillUnreadFrames).
      out = {};
      for (const p of images) {
        try {
          Object.assign(out, run([p], 300_000));
        } catch {
          /* left unread */
        }
      }
    }
  }
  return fillUnreadFrames(images.map((p) => (Array.isArray(out[p]) ? out[p]! : null)));
}
