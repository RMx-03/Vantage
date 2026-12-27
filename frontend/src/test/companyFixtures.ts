import type { CompanyParts, FinancialYear, InsiderLine } from '../types/company';

const read = { symbol: 'MSFT', provider: 'edgar', retrieved_at: '2026-12-27T15:00:00Z' };
const DAY = 86_400_000;

/** Weekdays up to Dec 24, 2026, `years` back. */
function weekdays(years: number): string[] {
  const end = Date.UTC(2026, 11, 24);
  const days: string[] = [];
  for (let t = Date.UTC(2026 - years, 11, 24); t <= end; t += DAY) {
    if (![0, 6].includes(new Date(t).getUTCDay())) days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}

/** Closes that rise by a cent a session, from $100; SPY from $400. */
export function prices(years = 5): CompanyParts['prices'] {
  const sessions = weekdays(years);
  return {
    ...read,
    provider: 'alpaca',
    sessions,
    closes: sessions.map((_, i) => 100 + i / 100),
    spy_closes: sessions.map((_, i) => 400 + i / 100),
  };
}

const year = (end: string, filed: string, revenue: number, net: number, eps: number | null): FinancialYear => ({
  period_end: end,
  filed,
  revenue,
  gross_profit: revenue * 0.6,
  operating_income: revenue * 0.4,
  net_income: net,
  diluted_eps: eps,
  operating_cash_flow: revenue * 0.45,
  capital_spending: revenue * 0.1,
  total_assets: revenue * 2,
  equity: revenue,
  cash: 30e9,
});

export const financials: CompanyParts['financials'] = {
  ...read,
  status: 'available',
  stale: false,
  cash_includes_restricted: false,
  years: [
    year('2022-06-30', '2022-07-28', 200e9, 70e9, null),
    year('2023-06-30', '2023-07-27', 210e9, 72e9, null),
    year('2024-06-30', '2024-07-30', 245e9, 88e9, 11.8),
    year('2025-06-30', '2025-07-30', 280e9, 100e9, 13.64),
    year('2026-06-30', '2026-07-29', 252e9, 90e9, 12.1),
  ],
  latest_quarter: {
    filed: '2026-10-28',
    current: { period_end: '2026-09-30', revenue: 88e9, operating_income: 40e9, net_income: 30e9, diluted_eps: 4.1 },
    year_earlier: { period_end: '2025-09-30', revenue: 80e9, operating_income: 41e9, net_income: -2e9, diluted_eps: null },
  },
  newer_report_filed: null,
};

const form = (n: number) => `https://www.sec.gov/Archives/edgar/data/789019/00000000000000000${n}/index.htm`;

export const filings: CompanyParts['filings'] = {
  ...read,
  since: '2025-12-27',
  items: [
    { filed: '2026-12-10', form: '8-K', item_codes: ['5.07', '9.01'], url: form(1) },
    { filed: '2026-11-02', form: '8-K', item_codes: ['9.99'], url: form(2) },
    { filed: '2026-10-28', form: '10-Q', item_codes: [], url: form(3) },
    { filed: '2026-08-14', form: '10-K/A', item_codes: [], url: form(4) },
    { filed: '2026-08-03', form: '8-K', item_codes: ['9.01'], url: form(5) },
  ],
};

export const insiderLine = (changes: Partial<InsiderLine> = {}): InsiderLine => ({
  filed: '2026-12-15',
  traded: '2026-12-11',
  form: '4',
  person: 'HOOD AMY E',
  other_people: 0,
  role: 'EVP, Chief Financial Officer',
  code: 'S',
  direction: 'disposed',
  shares: 12500,
  average_price: 482.531,
  value: 6031637.5,
  planned: true,
  url: form(6),
  ...changes,
});

export const insiders: CompanyParts['insiders'] = {
  ...read,
  since: '2026-09-28',
  lines: [
    insiderLine(),
    insiderLine({ person: 'Vanguard III LLC', other_people: 2, role: null, code: 'G', shares: 250, average_price: null, value: null, planned: false }),
    insiderLine({ form: '4/A', code: 'Q', direction: null, traded: null, shares: null, average_price: null, value: null, planned: false }),
  ],
  filings_total: 9,
  filings_without_share_lines: 1,
  filings_not_loaded: 0,
};

export const companyParts = (): CompanyParts => ({ prices: prices(), financials, filings, insiders });
