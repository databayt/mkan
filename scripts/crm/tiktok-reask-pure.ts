/**
 * Which held homes to ask their brokers about first (pure). A home held for want of a fresh broker yes is
 * ordered by how many real tenants asked for something like it, then by how new its ad is; a broker gets
 * one message.
 */

/** What one real tenant asked for, reduced to what a held home can be checked against. */
export interface Want {
  district: string | null;
  neighbourhoods: string[];
  bedrooms: number | null;
  maxMonthly: number | null;
}

export interface HeldHome {
  id: number;
  bedrooms: number | null;
  priceMonth: number | null;
  area: string | null;
  district: string | null;
  postedAt: number | null;
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const positive = (v: unknown) => (typeof v === 'number' && v > 0 ? v : null);

/** A stored requirements object as a Want; null for a nightly ask or one that names no place, size or budget. */
export function wantOf(requirements: unknown): Want | null {
  const r = (requirements ?? {}) as Record<string, unknown>;
  if (r.pricePeriod === 'night' || r.stay === 'nightly') return null;
  const list = Array.isArray(r.neighbourhoods) ? r.neighbourhoods.map(text).filter((s): s is string => !!s) : [];
  const one = text(r.neighbourhood);
  const w: Want = {
    district: text(r.district),
    neighbourhoods: list.length ? list : one ? [one] : [],
    bedrooms: typeof r.bedrooms === 'number' && r.bedrooms >= 0 ? r.bedrooms : null,
    maxMonthly: positive(r.maxPrice),
  };
  return w.district || w.neighbourhoods.length || w.bedrooms !== null || w.maxMonthly !== null ? w : null;
}

/** Whether a home answers an ask: every part the tenant named must fit; a fact the home lacks does not fit. */
export function fits(h: HeldHome, w: Want): boolean {
  if (w.bedrooms !== null && h.bedrooms !== w.bedrooms) return false;
  if (w.maxMonthly !== null && !(h.priceMonth && h.priceMonth <= w.maxMonthly)) return false;
  const inDistrict = !!w.district && (h.district ?? '').toUpperCase() === w.district.toUpperCase();
  if (w.neighbourhoods.length) {
    const address = (h.area ?? '').toLowerCase();
    return w.neighbourhoods.some((n) => address.includes(n.toLowerCase()));
  }
  return !w.district || inDistrict;
}

export const demandFor = (h: HeldHome, wants: readonly Want[]): number => wants.filter((w) => fits(h, w)).length;

/** Most asked for first, then the newest ad. */
export function rankHeld<T extends HeldHome>(homes: readonly T[], wants: readonly Want[]): T[] {
  return homes
    .map((h) => ({ h, n: demandFor(h, wants) }))
    .sort((a, b) => b.n - a.n || (b.h.postedAt ?? 0) - (a.h.postedAt ?? 0) || a.h.id - b.h.id)
    .map((x) => x.h);
}

/** One home a message: a bare "yes" to several homes says nothing about which (broker-inbox.ts askedHomes), so none would be confirmed. */
export const HOMES_PER_ASK = 1;

export interface Askable<T> {
  home: T;
  brokerUserId: string;
  phone: string;
}

/** At most `maxBrokers` messages, brokers in the order of their best home, each about its best home (HOMES_PER_ASK). One person under two accounts gets one. */
export function groupAsks<T>(askable: readonly Askable<T>[], maxBrokers: number): { brokerUserId: string; phone: string; homes: T[] }[] {
  const out = new Map<string, { brokerUserId: string; phone: string; homes: T[] }>();
  for (const a of askable) {
    const key = a.phone.replace(/\D/g, '');
    const g = out.get(key);
    if (g) {
      if (g.brokerUserId === a.brokerUserId && g.homes.length < HOMES_PER_ASK) g.homes.push(a.home);
    } else if (out.size < maxBrokers) out.set(key, { brokerUserId: a.brokerUserId, phone: a.phone, homes: [a.home] });
  }
  return [...out.values()];
}
