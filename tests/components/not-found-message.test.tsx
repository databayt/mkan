import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
const path = vi.hoisted(() => ({ now: '/en/giftcards' as string | null }));
vi.mock('next/navigation', () => ({ usePathname: () => path.now }));
import { NotFoundMessage } from '@/components/not-found-message';

const copy = { en: { notFound: 'Page not found', goHome: 'Go home' }, ar: { notFound: 'غير موجودة', goHome: 'الرئيسية' }, rw: { notFound: 'Ntibonetse', goHome: 'Ahabanza' }, fr: { notFound: 'Introuvable', goHome: 'Accueil' } };

describe('the not-found page', () => {
  it.each([['/en/giftcards', 'Page not found', 'ltr', '/en'], ['/ar/refer', 'غير موجودة', 'rtl', '/ar'], ['/rw/x', 'Ntibonetse', 'ltr', '/rw'], ['/fr', 'Introuvable', 'ltr', '/fr']])('%s speaks the language of its address', (now, text, dir, home) => {
    path.now = now;
    const { container } = render(<NotFoundMessage copy={copy} />);
    expect(screen.getByText(text)).toBeTruthy();
    expect(container.firstElementChild!.getAttribute('dir')).toBe(dir);
    expect(screen.getByRole('link').getAttribute('href')).toBe(home);
  });
});
