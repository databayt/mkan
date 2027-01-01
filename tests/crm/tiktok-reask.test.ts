/** Made-up homes, numbers and asks: the re-ask order, its batch, and the words a broker gets. */
import { describe, expect, it } from 'vitest';

import { demandFor, groupAsks, HOMES_PER_ASK, rankHeld, wantOf, type HeldHome, type Want } from '../../scripts/crm/tiktok-reask-pure';
import { reaskAboutMessage, reaskMessage } from '@/components/agent/broker-message';
import { actionArgv, actionEffect, parseAction } from '@/lib/monetize/actions';

const home = (id: number, over: Partial<HeldHome> = {}): HeldHome => ({ id, bedrooms: 2, priceMonth: 400_000, area: 'Kabeza, Kigali', district: 'Kicukiro', postedAt: id, ...over });

describe('the order of the re-ask', () => {
  const wants = [
    wantOf({ neighbourhood: 'Remera', bedrooms: 1 }),
    wantOf({ neighbourhoods: ['Remera', 'Kabeza'], maxPrice: 300_000, pricePeriod: 'month' }),
    wantOf({ district: 'GASABO', bedrooms: 1 }),
  ].filter((w): w is Want => !!w);

  it('puts the home more tenants ask for first, then the newest ad', () => {
    const plain = home(1);
    const newer = home(2);
    const wanted = home(3, { bedrooms: 1, priceMonth: 250_000, area: 'Remera', district: 'Gasabo', postedAt: 0 });
    expect(demandFor(wanted, wants)).toBe(3);
    expect(rankHeld([plain, newer, wanted], wants).map((h) => h.id)).toEqual([3, 2, 1]);
  });
  it('counts nothing for a nightly ask or an empty one', () => {
    expect(wantOf({ pricePeriod: 'night', maxPrice: 50_000 })).toBeNull();
    expect(wantOf({})).toBeNull();
    expect(wantOf(null)).toBeNull();
  });
});

describe('the batch', () => {
  const ask = (id: number, user: string, phone: string) => ({ home: home(id), brokerUserId: user, phone });
  it('sends one message a broker about one home, so a plain yes says which', () => {
    const groups = groupAsks([ask(1, 'a', '+250700000001'), ask(2, 'b', '+250700000002'), ask(3, 'a', '+250700000001'), ask(4, 'c', '+250700000003'), ask(5, 'a', '250700000001'), ask(6, 'a', '+250700000001')], 2);
    expect(groups.map((g) => g.homes.map((h) => h.id))).toEqual([[1], [2]]);
    expect(HOMES_PER_ASK).toBe(1);
  });
});

describe('what the broker and Abdout read', () => {
  it('never claims a client, in any language', () => {
    for (const lang of ['EN', 'FR', 'RW']) {
      const body = reaskMessage([{ title: 'K1', link: 'https://example.test/k/K1' }], { introduce: true, lang });
      expect(body).toContain('https://example.test/k/K1');
      expect(body).not.toMatch(/client|umukiriya/i);
    }
  });
  it('is an allowlisted decision whose yes runs the send with its cap', () => {
    const a = parseAction('tiktok.reask', { brokers: 5, homes: 9, held: 62 });
    if (!a.ok) throw new Error(a.error);
    expect(actionArgv(a.kind, a.params)).toEqual(['tt:reask', '--send', '--max=5']);
    expect(actionEffect(a.kind, a.params)).toMatch(/62 homes held/);
    expect(parseAction('tiktok.reask', { brokers: 50, homes: 9, held: 62 }).ok).toBe(false);
  });
});
describe('a question back on a re-ask', () => {
  it('says no one has picked the home, in every language', () => {
    for (const lang of ['EN', 'FR', 'RW']) expect(reaskAboutMessage('seed', lang)).not.toMatch(/client|tenant|locataire|umukiriya/i);
  });
});
