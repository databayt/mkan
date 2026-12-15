/**
 * Agency mode (agency-pure.ts / agency.ts): the scope is read from the chat's first tenant message, only a
 * switched-on broker scopes, an ordinary chat is untouched, and the search is asked for the agency's ids only.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENCY_KEY, agencyOfMessages, isLicensed, readAgencyToken, scopedIds } from '@/components/agent/agency-pure';
import { AGENCY_NOTE, driverSystem } from '@/components/agent/driver-pure';

const state = vi.hoisted(() => ({ ids: [] as string[] }));
const links = vi.hoisted(() => ({ rows: [] as { listingId: number; brokerId: string }[] }));
vi.mock('@/components/agent/wa-state', () => ({ readState: vi.fn(async (_k: string, empty: unknown) => (state.ids.length ? { ids: state.ids } : empty)) }));
vi.mock('@/lib/db', () => ({
  db: {
    listingBroker: {
      findMany: vi.fn(async ({ where }: { where: { listingId?: number; brokerId?: string | { in: string[] } } }) =>
        links.rows.filter((r) => (where.listingId == null || r.listingId === where.listingId) && (where.brokerId == null || (typeof where.brokerId === 'string' ? r.brokerId === where.brokerId : where.brokerId.in.includes(r.brokerId)))),
      ),
    },
    broker: { findUnique: vi.fn(async () => ({ name: 'Test agency' })) },
  },
}));

const A = 'cmtestagencyaaaaaaaaaaaaa';
const B = 'cmtestagencybbbbbbbbbbbbb';

describe('agency token and chat scope', () => {
  it('reads agency:<id> and strips it from the words', () => {
    expect(readAgencyToken(`hello agency:${A}`)).toEqual({ id: A, rest: 'hello' });
    expect(readAgencyToken(`agency:${A}`)).toEqual({ id: A, rest: '' });
    expect(readAgencyToken('agency:short')).toBeNull();
    expect(readAgencyToken('2 bedrooms in Kicukiro')).toBeNull();
  });
  it('takes the scope from the first tenant message only', () => {
    expect(agencyOfMessages([{ role: 'user', text: 'hi', agency: A }, { role: 'agent' }, { role: 'user', text: 'x', agency: B }])).toBe(A);
    expect(agencyOfMessages([{ role: 'user', text: 'hi' }, { role: 'user', text: 'x', agency: B }])).toBeNull();
    expect(agencyOfMessages(null)).toBeNull();
  });
  it('keeps only the scope\'s homes in ranking', () => {
    const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
    expect(scopedIds(rows, new Set([2])).map((r) => r.id)).toEqual([2]);
    expect(scopedIds(rows, new Set()).length).toBe(0);
    expect(scopedIds(rows, null).length).toBe(3);
  });
  it('is off unless the broker is in the switch', () => {
    expect(AGENCY_KEY).toBe('agency:on');
    expect(isLicensed({}, A)).toBe(false);
    expect(isLicensed({ ids: [B] }, A)).toBe(false);
    expect(isLicensed({ ids: [A] }, A)).toBe(true);
  });
  it('tells the model to speak as that agency', () => {
    expect(driverSystem(undefined, true)).toContain(AGENCY_NOTE);
    expect(driverSystem(undefined, false)).not.toContain('AGENCY CHAT');
  });
});

describe('agency.ts', () => {
  beforeEach(() => {
    state.ids = [];
    links.rows = [{ listingId: 10, brokerId: A }, { listingId: 11, brokerId: A }, { listingId: 20, brokerId: B }];
  });
  it('an ordinary chat has no scope, and a switched-off broker has none', async () => {
    const { agencyScope, agencyForHome } = await import('@/components/agent/agency');
    expect(await agencyScope([{ role: 'user', text: 'hi' }])).toBeNull();
    expect(await agencyScope([{ role: 'user', text: 'hi', agency: A }])).toBeNull(); // off for everyone
    expect(await agencyForHome(10)).toBeNull();
  });
  it('a licensed broker\'s chat is scoped to its own homes; another broker\'s home opens no agency', async () => {
    state.ids = [A];
    const { agencyScope, agencyForHome } = await import('@/components/agent/agency');
    const scope = await agencyScope([{ role: 'user', text: 'hi', agency: A }]);
    expect([...scope!.ids].sort()).toEqual([10, 11]);
    expect(await agencyForHome(10)).toBe(A);
    expect(await agencyForHome(20)).toBeNull();
    expect(await agencyScope([{ role: 'user', text: 'hi', agency: B }])).toBeNull();
  });
});
