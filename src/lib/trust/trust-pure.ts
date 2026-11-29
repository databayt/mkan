/**
 * Trust facts a surface may state — pure. A badge shows only when a counted fact backs it
 * (docs/trust.md, docs/engage.md persuasion rules): "Checked today" needs a broker's confirmation in the
 * last 72 h; nothing here invents views, urgency or "people are looking".
 */

/** A broker's yes older than this is not "checked today". */
export const CHECKED_HOURS = 72;

export function isCheckedRecently(confirmedAt: Date | string | null | undefined, now: Date = new Date(), hours = CHECKED_HOURS): boolean {
  if (!confirmedAt) return false;
  const t = confirmedAt instanceof Date ? confirmedAt.getTime() : Date.parse(confirmedAt);
  if (!Number.isFinite(t)) return false;
  const age = now.getTime() - t;
  return age >= 0 && age < hours * 3_600_000;
}
