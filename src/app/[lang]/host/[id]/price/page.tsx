"use client";
// Disable static generation for this page
export const dynamic = 'force-dynamic';

import React, { useState } from 'react';
import { useRouter, usePathname, useParams } from 'next/navigation';
import { formatCurrency } from '@/lib/i18n/formatters';
import type { Locale } from '@/components/internationalization/config';
import HostStepLayout from '@/components/host/host-step-layout';
import { Button } from '@/components/ui/button';
import { ChevronDown } from 'lucide-react';
import { useHostValidation } from '@/context/onboarding-validation-context';
import { ListingProvider, useListing } from '@/components/host/use-listing';
import { cn } from '@/lib/utils';
import { useDictionary } from '@/components/internationalization/dictionary-context';

interface PricePageProps {
  params: Promise<{ id: string }>;
}

// The input keeps a plain latin ISO prefix in both locales; the code is the
// listing's own currency, set from the site it was started on. This step sets how
// the home is let (by the month or by the night) and that price, never the currency.
type Period = 'NIGHTLY' | 'MONTHLY';

const PricePageContent = ({ params }: PricePageProps) => {
  const router = useRouter();
  const pathname = usePathname();
  const dict = useDictionary();
  const [id, setId] = React.useState<string>('');
  const { enableNext, disableNext } = useHostValidation();
  const { listing, updateListingData, loadListing } = useListing();
  const routeParams = useParams<{ lang?: string }>();
  const lang = (routeParams?.lang ?? 'en') as Locale;
  const listingCurrency = listing?.currency ?? 'SDG';
  const CURRENCY_PREFIX = `${listingCurrency} `;
  const [period, setPeriod] = useState<Period>('NIGHTLY');
  const monthly = period === 'MONTHLY';
  // Starts empty: a number the owner never typed must not become their price.
  const [price, setPrice] = useState<number>(0);
  const [isFocused, setIsFocused] = useState<boolean>(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const hydrated = React.useRef(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = React.useRef<(() => Promise<void>) | null>(null);

  React.useEffect(() => {
    params.then((resolvedParams) => {
      setId(resolvedParams.id);
      // Load the listing data in the background
      const listingId = parseInt(resolvedParams.id);
      if (!isNaN(listingId)) {
        loadListing(listingId).catch(console.error);
      }
    });
  }, [params, loadListing]);

  // Load existing price from listing
  React.useEffect(() => {
    if (!listing || hydrated.current) return;
    hydrated.current = true;
    const saved: Period = listing.rentPeriod ?? 'NIGHTLY';
    setPeriod(saved);
    setPrice((saved === 'MONTHLY' ? listing.priceMonth : listing.pricePerNight) ?? 0);
  }, [listing]);

  React.useEffect(() => {
    if (price > 0) enableNext();
    else disableNext();
  }, [price, enableNext, disableNext]);

  // One save per pause in typing, so a slow earlier save can never land after the last one.
  const save = (next: Period, amount: number) => {
    if (timer.current) clearTimeout(timer.current);
    pending.current = () => updateListingData(next === 'MONTHLY' ? { rentPeriod: next, priceMonth: amount } : { rentPeriod: next, pricePerNight: amount });
    timer.current = setTimeout(flush, 500);
  };
  const flush = () => {
    const run = pending.current;
    pending.current = null;
    void run?.();
  };
  const flushRef = React.useRef(flush);
  React.useEffect(() => {
    flushRef.current = flush;
  });
  // Leaving the step saves what was typed last.
  React.useEffect(() => () => flushRef.current(), []);

  const choosePeriod = (next: Period) => {
    if (next === period) return;
    const amount = (next === 'MONTHLY' ? listing?.priceMonth : listing?.pricePerNight) ?? 0;
    setPeriod(next);
    setPrice(amount);
    save(next, amount);
  };

  React.useEffect(() => {
    // Auto-focus the input when component mounts
    if (inputRef.current) {
      inputRef.current.focus();
      setIsFocused(true);
      // Position cursor at the end
      const length = inputRef.current.value.length;
      inputRef.current.setSelectionRange(length, length);
    }
  }, []);

  React.useEffect(() => {
    // Position cursor at the end whenever price changes
    if (inputRef.current && isFocused) {
      const length = inputRef.current.value.length;
      inputRef.current.setSelectionRange(length, length);
    }
  }, [price, isFocused]);

  const handlePriceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Strip everything but digits so edits anywhere in "SDG 25000" parse clean.
    const numValue = parseInt(e.target.value.replace(/[^\d]/g, ''), 10) || 0;
    setPrice(numValue);
    save(period, numValue);
  };

  // Phase 1 is contact-only with no platform fees — the guest sees exactly the
  // nightly price (the old "+22" was a fabricated fee estimate).
  const guestPriceBeforeTaxes = price;
  const t = dict.hosting.pages.price;

  return (
    <HostStepLayout
      title={monthly ? t.monthTitle : t.title}
      subtitle={monthly ? t.monthSubtitle : t.nightSubtitle}
    >
      <div className="flex flex-col items-center">
        <div role="radiogroup" aria-label={t.letHow} className="mb-8 inline-flex rounded-full border border-border p-1">
          {(['MONTHLY', 'NIGHTLY'] as const).map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={period === p}
              onClick={() => choosePeriod(p)}
              className={cn('h-10 rounded-full px-5 text-sm font-medium transition-colors', period === p ? 'bg-foreground text-background' : 'text-foreground hover:bg-muted')}
            >
              {p === 'MONTHLY' ? t.byMonth : t.byNight}
            </button>
          ))}
        </div>

        {/* Large price display with edit functionality */}
        <div className="flex items-center justify-center mb-6">
          <div className="relative flex items-center">
            <input
              ref={inputRef}
              type="text"
              value={`${CURRENCY_PREFIX}${price}`}
              onChange={handlePriceChange}
              onFocus={() => setIsFocused(true)}
              onBlur={() => setIsFocused(false)}
              onKeyDown={(e) => {
                // Prevent cursor from moving before the currency prefix
                if (e.key === 'ArrowLeft' || e.key === 'Home') {
                  const selectionStart = e.currentTarget.selectionStart || 0;
                  if (selectionStart <= CURRENCY_PREFIX.length) {
                    e.preventDefault();
                    e.currentTarget.setSelectionRange(CURRENCY_PREFIX.length, CURRENCY_PREFIX.length);
                  }
                }
              }}
              onClick={(e) => {
                // Ensure cursor doesn't go before the currency prefix
                const selectionStart = e.currentTarget.selectionStart || 0;
                if (selectionStart < CURRENCY_PREFIX.length) {
                  e.currentTarget.setSelectionRange(CURRENCY_PREFIX.length, CURRENCY_PREFIX.length);
                }
              }}
              className="display text-foreground border-none outline-none text-center w-auto min-w-0 bg-transparent"
              style={{
                // 0.66em/char: wide enough for the caps "SDG " prefix — the old
                // 0.6 estimate clipped the first glyph at display size.
                width: `${(`${CURRENCY_PREFIX}${price}`).length * 0.66}em`,
                caretColor: 'var(--foreground)'
              }}
            />
            {!isFocused && (
              <div 
                className="ms-4 w-8 h-8 bg-muted rounded-full flex items-center justify-center cursor-pointer hover:bg-accent transition-colors"
                onClick={() => {
                  if (inputRef.current) {
                    inputRef.current.focus();
                  }
                }}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M11.013 1.427a1.75 1.75 0 0 1 2.474 0l1.086 1.086a1.75 1.75 0 0 1 0 2.474l-8.61 8.61c-.21.21-.47.364-.756.445l-3.251.93a.75.75 0 0 1-.927-.928l.929-3.25c.081-.286.235-.547.445-.758l8.61-8.61Z" stroke="currentColor" strokeWidth="1.5" fill="none"/>
                  <path d="m5.692 10.497 1.497 1.497-2.234.639-.002.002.002-.002.637-2.136Z" stroke="currentColor" strokeWidth="1.5" fill="none"/>
                </svg>
              </div>
            )}
          </div>
        </div>

        {/* Guest price info */}
        <div className="mb-4">
          <Button variant="ghost" className="inline-flex items-center space-x-2 text-muted-foreground hover:text-foreground">
            <span>{(monthly ? t.tenantSees : t.guestPriceBeforeTaxes)
              // dictionary strings still bake in "SDG" / "ج.س" around {price}; formatCurrency adds the listing's own
              .replace(/\s*(SDG|ج\.س)\s*/g, ' ')
              .replace('{price}', formatCurrency(guestPriceBeforeTaxes, lang, listingCurrency))
              .trim()}</span>
            <ChevronDown size={16} />
          </Button>
        </div>

        {/* View similar listings button */}
        <div className="mb-4">
          <Button variant="outline" className="inline-flex items-center space-x-2 rounded-full">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
              <circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" strokeWidth="1.5"/>
              <path d="M8 1v3M8 12v3M15 8h-3M4 8H1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
            <span>{dict.hosting.pages.price.viewSimilarListings}</span>
          </Button>
        </div>

        {/* Learn more link */}
        <div className="">
          <Button variant="link" className="text-muted-foreground underline hover:no-underline p-0">
            {dict.hosting.pages.price.learnMoreAboutPricing}
          </Button>
        </div>
      </div>
    </HostStepLayout>
  );
};

const PricePage = ({ params }: PricePageProps) => {
  return (
    <ListingProvider>
      <PricePageContent params={params} />
    </ListingProvider>
  );
};

export default PricePage; 