/**
 * The relay path's viewing time, asked at the pick (Mkan stays in the middle, no numbers swapped):
 * the question the tenant gets while the broker is being asked, the time as kept on the broker request
 * (BrokerRequest.need `wantedAt` / `carriedAt`, no migration), and the words around the one Yes on
 * /monetize. Pure, so the tests read exactly what each side is told.
 */
type Lang = "ar" | "en" | "rw" | "fr" | "sw";

/** Asked beside "I'm checking": the broker ask is already out, so no answer here holds nothing up. */
export function pickTimeQuestion(lang: Lang): string {
  if (lang === "ar") return "ومتى تحب أن تراه؟ أرسل اليوم والوقت، مثل «غداً 10 صباحاً».";
  if (lang === "rw") return "Wifuza kuyireba ryari? Ohereza umunsi n'isaha, nka \"ejo saa yine\".";
  if (lang === "fr") return "Et quand voulez-vous le visiter ? Envoyez un jour et une heure, par exemple « demain 10 h ».";
  if (lang === "sw") return "Na ungependa kuiona lini? Tuma siku na saa, kama \"kesho saa nne\".";
  return "And when would you like to see it? Send a day and time, like \"tomorrow 10am\".";
}

/** The broker said yes; the booking waits for Mkan's one Yes. Never says it is booked. */
export function pickPendingTenantLine(lang: Lang, label: string): string {
  if (lang === "ar") return `موعدك: ${label}. أثبّت الحجز الآن وسأرسل لك التأكيد هنا.`;
  if (lang === "rw") return `Igihe wahisemo: ${label}. Ndimo kubyemeza, nzakoherereza icyemezo hano.`;
  if (lang === "fr") return `Votre créneau : ${label}. Je finalise la réservation et je vous envoie la confirmation ici.`;
  if (lang === "sw") return `Muda wako: ${label}. Nakamilisha uhifadhi, nitakutumia uthibitisho hapa.`;
  return `Your time: ${label}. I'm locking in the booking and will send the confirmation here.`;
}

/** To the broker who said yes to the tenant's time, before the booking is confirmed. */
export function pickPendingBrokerLine(lang: string | null | undefined, en: string, rw: string, fr?: string): string {
  const l = (lang ?? "").toUpperCase();
  if (l === "RW") return `Murakoze: ${rw}. Turabyemeza vuba.`;
  if (l === "FR") return `Merci : ${fr ?? en}. Nous vous confirmons très vite.`;
  return `Thank you: ${en}. We'll confirm it to you shortly.`;
}

export type PickTime = { at: Date; carried: boolean };

const iso = (v: unknown): string | null => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null);

/** The tenant's time on a broker request; `carried`: the message the broker got named exactly that time. */
export function readPickTime(need: unknown): PickTime | null {
  const n = need as { wantedAt?: unknown; carriedAt?: unknown } | null;
  const wanted = iso(n?.wantedAt);
  if (!wanted) return null;
  return { at: new Date(wanted), carried: iso(n?.carriedAt) === wanted };
}

/**
 * The one time an availability ask may name: a message about a single home whose requests carry a tenant's
 * time still ahead (the earliest, when two tenants are on it). Several homes in one message keep the plain ask.
 */
export function timeToCarry(requests: readonly { listingId: number; need: unknown }[], now: Date): Date | null {
  if (new Set(requests.map((r) => r.listingId)).size !== 1) return null;
  const times = requests.map((r) => readPickTime(r.need)?.at.getTime()).filter((t): t is number => t != null && t > now.getTime());
  return times.length ? new Date(Math.min(...times)) : null;
}

/** /find's optional "when" field (a datetime-local value, read as Kigali time): ahead, 07:00–19:00, within a month. */
export function parseWebTime(value: string | null | undefined, now: Date): Date | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(value?.trim() ?? "");
  if (!m) return null;
  const hour = Number(m[2]);
  if (hour < 7 || hour > 19 || (hour === 19 && m[3] !== "00")) return null;
  const at = new Date(`${m[1]}T${m[2]}:${m[3]}:00+02:00`);
  if (Number.isNaN(at.getTime()) || at.getTime() <= now.getTime() || at.getTime() - now.getTime() > 31 * 86_400_000) return null;
  return at;
}

/** What the booked-after-the-Yes step needs to tell the broker: kept beside the open decision. */
export const pickDecisionKey = (taskId: string, listingId: number) => `pick-decision:${taskId}:${listingId}`;
export type PickDecision = { at: string; brokerPhone: string; tenant: string; lang: string };
