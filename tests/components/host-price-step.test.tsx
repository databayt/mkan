import { act, fireEvent, render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/components/internationalization/en.json';

const m = vi.hoisted(() => ({ listing: null as Record<string, unknown> | null, update: vi.fn(async () => {}), next: vi.fn(), stop: vi.fn() }));
const load = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('next/navigation', () => ({ useRouter: () => ({}), usePathname: () => '/en/host/1/price', useParams: () => ({ lang: 'en' }) }));
vi.mock('@/components/host/use-listing', () => ({
  ListingProvider: ({ children }: { children: React.ReactNode }) => children,
  useListing: () => ({ listing: m.listing, updateListingData: m.update, loadListing: load }),
}));
vi.mock('@/context/onboarding-validation-context', () => ({ useHostValidation: () => ({ enableNext: m.next, disableNext: m.stop }) }));
vi.mock('@/components/internationalization/dictionary-context', () => ({ useDictionary: () => en }));
import PricePage from '@/app/[lang]/host/[id]/price/page';

const open = async () => {
  const params = Promise.resolve({ id: '1' });
  let r!: ReturnType<typeof render>;
  await act(async () => {
    r = render(<Suspense><PricePage params={params} /></Suspense>);
  });
  return r;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
});

describe('the price step', () => {
  it('asks a Rwanda home for its monthly rent in francs, empty until typed', async () => {
    m.listing = { id: 1, rentPeriod: 'MONTHLY', currency: 'RWF' };
    await open();
    expect(screen.getByText(en.hosting.pages.price.monthTitle)).toBeTruthy();
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('RWF 0');
    expect(m.next).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'RWF 45000' } });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'RWF 450000' } });
    await act(async () => void vi.advanceTimersByTime(600));
    expect(m.update).toHaveBeenCalledTimes(1);
    expect(m.update).toHaveBeenCalledWith({ rentPeriod: 'MONTHLY', priceMonth: 450000 });
    expect(m.next).toHaveBeenCalled();
  });

  it('switches to a nightly price', async () => {
    m.listing = { id: 1, rentPeriod: 'MONTHLY', priceMonth: 450000, pricePerNight: 30000, currency: 'RWF' };
    await open();
    fireEvent.click(screen.getByRole('radio', { name: en.hosting.pages.price.byNight }));
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('RWF 30000');
    await act(async () => void vi.advanceTimersByTime(600));
    expect(m.update).toHaveBeenCalledWith({ rentPeriod: 'NIGHTLY', pricePerNight: 30000 });
  });

  it('saves the last number when the owner leaves at once', async () => {
    m.listing = { id: 1, rentPeriod: 'NIGHTLY', pricePerNight: 20000, currency: 'SDG' };
    const { unmount } = await open();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'SDG 25000' } });
    unmount();
    expect(m.update).toHaveBeenCalledWith({ rentPeriod: 'NIGHTLY', pricePerNight: 25000 });
  });
});
