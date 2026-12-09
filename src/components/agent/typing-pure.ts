/**
 * The real-time feel (Track E): a person types for a moment before a message lands. The delay scales with the reply
 * (about 35 ms a character), is never under 1.5 s or over 6 s, and counts what the turn already took, so a slow model
 * call is not followed by another wait. Never minutes. `MKAN_WA_HUMAN_DELAY=off` turns it off (tests, replays).
 */
export const TYPING_MIN_MS = 1_500;
export const TYPING_MAX_MS = 6_000;
const PER_CHAR_MS = 35;

export const humanDelayOn = (flag: string | undefined = process.env.MKAN_WA_HUMAN_DELAY): boolean => !/^(?:0|off|false|no)$/i.test((flag ?? "").trim());

/** How much longer to show "typing…" before sending `length` characters, `elapsedMs` after the person's message arrived. */
export function typingDelayMs(length: number, elapsedMs = 0): number {
  const target = Math.min(TYPING_MAX_MS, Math.max(TYPING_MIN_MS, Math.round(length * PER_CHAR_MS)));
  return Math.max(0, target - Math.max(0, elapsedMs));
}

/** A gap between two bubbles of one answer (the video, then the words): short, so the second reads as a follow-up. */
export const BUBBLE_GAP_MS = 1_200;
