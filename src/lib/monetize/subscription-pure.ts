/**
 * The broker lead subscription (docs/broker-subscription.md): RWF 20,000 a month or 50,000 for three,
 * the first month free, three brokers per zone, and fewer than three tenants in a paid month makes the
 * next one free. Pure, so the tests read exactly who gets a tenant and what a receipt says.
 */
import { AREA_ZONES, monthlyCeiling, wantedZone, zoneMatch } from "@/components/agent/demand-pure";
import { needSummary } from "@/components/agent/broker-message";
import type { Requirements } from "@/components/agent/requirements";
import { KIGALI_ZONE_BY_SLUG, zoneLabel, zoneWithin } from "@/lib/geo/kigali-zones";

export const MONTH_RWF = 20_000;
export const QUARTER_RWF = 50_000;
export const ZONE_CAP = 3;
export const GUARANTEE_LEADS = 3;
/** The renewal reminder goes this many days before the period ends. */
export const REMIND_DAYS = 5;
/** A tenant's search older than this is not sent as a lead: they have likely found a home or given up. */
export const LEAD_FRESH_HOURS = 72;

const DAY = 86_400_000;
const KIGALI_MS = 2 * 3_600_000;

export interface Period {
  freeUntil: Date;
  paidUntil: Date | null;
  cancelledAt: Date | null;
}

/** Calendar months later; 31 January + 1 month is the last day of February. */
export function addMonths(from: Date, months: number): Date {
  const d = new Date(from);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

export const endsAt = (s: Period): Date => (s.paidUntil && s.paidUntil > s.freeUntil ? s.paidUntil : s.freeUntil);

export type SubState = "free" | "paid" | "lapsed" | "cancelled";

export function subState(s: Period, now: Date): SubState {
  if (s.cancelledAt) return "cancelled";
  if (now >= endsAt(s)) return "lapsed";
  return now < s.freeUntil ? "free" : "paid";
}

export const isActive = (s: Period, now: Date): boolean => {
  const state = subState(s, now);
  return state === "free" || state === "paid";
};

/** Months a payment buys, or null for an amount that is not on the price list. */
export function monthsFor(amountRwf: number): number | null {
  if (!Number.isInteger(amountRwf) || amountRwf <= 0) return null;
  if (amountRwf % QUARTER_RWF === 0) return (amountRwf / QUARTER_RWF) * 3;
  if (amountRwf % MONTH_RWF === 0) return amountRwf / MONTH_RWF;
  return null;
}

/** Paid time starts where the current period ends, so paying early loses no days. */
export function extendedUntil(s: Period, months: number, now: Date): Date {
  const end = endsAt(s);
  return addMonths(end > now ? end : now, months);
}

/** One reminder per period: due in the last days before it ends, never twice for the same end date. */
export function reminderDue(s: Period & { remindedFor: Date | null }, now: Date): boolean {
  if (!isActive(s, now)) return false;
  const end = endsAt(s);
  if (end.getTime() - now.getTime() > REMIND_DAYS * DAY) return false;
  return s.remindedFor?.getTime() !== end.getTime();
}

/** The zones already holding the full number of subscribers, among the ones asked for. */
export function fullZones(wanted: string[], others: (Period & { zoneSlugs: string[] })[], now: Date): string[] {
  const active = others.filter((o) => isActive(o, now));
  return wanted.filter((z) => active.filter((o) => o.zoneSlugs.some((s) => zoneWithin(z, s) || zoneWithin(s, z))).length >= ZONE_CAP);
}

/**
 * Did this tenant say yes to Mkan going to a broker for them? Only a home they picked counts
 * (`BrokerRequest.consentAt`). Leaving a number, or the alert the line opens by itself
 * (`TenantRequest.optInAt`), is not a yes: such a tenant is never sent to a subscriber.
 */
export const tenantConsented = (requests: { consentAt: Date | null }[]): boolean => requests.some((r) => r.consentAt !== null);

export interface SubscriberFit {
  zoneSlugs: string[];
  priceMin: number | null;
  stays: string[];
}

/**
 * Is this tenant one of this subscriber's? Their area must be one the broker pays for, their budget not
 * far under the broker's cheapest home, and a nightly stay only goes to a broker who lets by the night.
 * A search that names no area reaches nobody: "somewhere in Kigali" is not a lead for a zone.
 */
export function leadFits(sub: SubscriberFit, r: Requirements): boolean {
  const ceiling = monthlyCeiling(r);
  if (ceiling && sub.priceMin != null && sub.priceMin > ceiling * 1.3) return false;
  if (r.stay === "short" && !sub.stays.includes("night")) return false;

  const places = r.neighbourhoods?.length ? r.neighbourhoods : [r.neighbourhood];
  const wanted = places.map((n) => wantedZone({ ...r, neighbourhood: n })).filter((z) => z !== null);
  if (wanted.length) return wanted.some((z) => zoneMatch(sub.zoneSlugs, z) > 0);
  if (r.district) return sub.zoneSlugs.some((s) => KIGALI_ZONE_BY_SLUG.get(s)?.district === r.district);
  if (r.area) return sub.zoneSlugs.some((s) => AREA_ZONES[r.area!].some((a) => zoneWithin(a, s) || zoneWithin(s, a)));
  return false;
}

const rwf = (n: number) => `RWF ${n.toLocaleString("en-US")}`;
const isRw = (lang: string | null | undefined) => lang?.toUpperCase() === "RW";

/** "9 Jan 2027" in Kigali's calendar. */
export function dateLabel(d: Date): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(d.getTime() + KIGALI_MS));
}

const zonesText = (slugs: string[], lang: "en" | "rw") => slugs.map((s) => zoneLabel(s, lang) ?? s).join(", ");

/** The tenant's needs, never their number or name: they asked Mkan for a home, not to be called by brokers. */
export function leadMessage(r: Requirements, lang: string | null | undefined): string {
  const need = needSummary(r);
  if (isRw(lang)) return `Mkan: umukiriya mushya mu duce ukoreramo. Arashaka ${need.rw}.\nUfite inzu ibereye? Ohereza video n'igiciro hano.`;
  return `Mkan: a new tenant in your area. Looking for ${need.en}.\nGot a home that fits? Send the video and the price here.`;
}

export const receiptNumber = (entryId: string, receivedAt: Date): string =>
  `MK-S-${new Date(receivedAt.getTime() + KIGALI_MS).toISOString().slice(0, 7).replace("-", "")}-${entryId.slice(-6).toUpperCase()}`;

export function receiptMessage(
  p: { number: string; amountRwf: number; receivedAt: Date; until: Date; zoneSlugs: string[]; ref: string },
  lang: string | null | undefined,
): string {
  if (isRw(lang))
    return `Mkan: inyemezabwishyu ${p.number}\nTwakiriye ${rwf(p.amountRwf)} ku wa ${dateLabel(p.receivedAt)} (MoMo ${p.ref}).\nIfatabuguzi ryawe (${zonesText(p.zoneSlugs, "rw")}) rigeza ku wa ${dateLabel(p.until)}. Murakoze!`;
  return `Mkan receipt ${p.number}\nReceived ${rwf(p.amountRwf)} on ${dateLabel(p.receivedAt)} (MoMo ${p.ref}).\nYour subscription for ${zonesText(p.zoneSlugs, "en")} runs until ${dateLabel(p.until)}. Thank you!`;
}

export function renewalMessage(p: { until: Date; free: boolean; leads: number; payTo: string | null }, lang: string | null | undefined): string {
  const price = `${rwf(MONTH_RWF)}`;
  const quarter = `${rwf(QUARTER_RWF)}`;
  if (isRw(lang)) {
    const pay = p.payTo ? ` Wishyura kuri ${p.payTo}.` : "";
    return `Mkan: ${p.free ? "ukwezi kwawe k'ubuntu" : "ifatabuguzi ryawe"} rirangira ku wa ${dateLabel(p.until)}. Twakoherereje abakiriya ${p.leads}.\nGukomeza: ${price} ku kwezi, cyangwa ${quarter} amezi 3.${pay}`;
  }
  const pay = p.payTo ? ` Pay to ${p.payTo}.` : "";
  return `Mkan: your ${p.free ? "free month" : "subscription"} ends on ${dateLabel(p.until)}. Tenants we sent you: ${p.leads}.\nTo keep them coming: ${price} a month, or ${quarter} for 3 months.${pay}`;
}
