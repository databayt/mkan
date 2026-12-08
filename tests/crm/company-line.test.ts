/** "Mkan is a product of Databayt Ltd" + TIN: the three footer dictionaries and the TikTok card. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import ar from '../../src/components/internationalization/ar.json';
import en from '../../src/components/internationalization/en.json';
import rw from '../../src/components/internationalization/rw.json';
import { COMPANY, COMPANY_LINE_EN, companyLine } from '../../src/lib/company';
import type { PostRow } from '../../scripts/crm/tiktok-post-pure';
import { cardStillsV3 } from '../../scripts/crm/tiktok-v3-card';
import { cardLines, cardLinesV3, companyCardLine } from '../../scripts/crm/tiktok-v2-pure';

const row = { id: 6972, code: null, priceMonth: 300_000, bedrooms: 2, bathrooms: 1, propertyType: 'Villa', area: 'Kimihurura', district: 'Gasabo' } as PostRow;
const LINE = `Mkan is a product of Databayt Ltd · TIN ${COMPANY.tin}`;
const root = join(__dirname, '..', '..');

describe('the footer line', () => {
  it.each([
    ['en', en],
    ['ar', ar],
    ['rw', rw],
  ])('%s names the company and the TIN', (_, dict) => {
    const s = companyLine(dict.siteFooter.productOf);
    expect(s).toContain(COMPANY.name);
    expect(s).toContain(COMPANY.tin);
    expect(s).not.toMatch(/[{}]/);
  });
  it('English is the fallback', () => {
    expect(en.siteFooter.productOf).toBe(COMPANY_LINE_EN);
    expect(companyLine()).toBe(LINE);
  });
  it.each(['site/footer', 'template/footer/site-footer', 'landing/footer', 'hosting/hosting-footer'])('%s renders it', (f) => {
    expect(readFileSync(join(root, 'src/components', `${f}.tsx`), 'utf8')).toContain('<CompanyLine');
  });
});

describe('the TikTok card trust line', () => {
  it('is on both cards unless switched off', () => {
    expect(cardLines(row, '').company).toBe(LINE);
    expect(cardLinesV3(row, '').company).toBe(LINE);
    expect(companyCardLine({})).toBe(LINE);
    expect(companyCardLine({ TIKTOK_COMPANY_LINE: '0' })).toBeNull();
  });
  it('is drawn on card v3 at a readable size', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mkan-card-'));
    try {
      const out = await cardStillsV3(dir, cardLinesV3(row, '+250 780 000 000'), 0.6);
      expect(out.sizes.company).toBeGreaterThanOrEqual(22);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
