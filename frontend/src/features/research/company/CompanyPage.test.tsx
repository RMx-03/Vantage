import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getCompanyPart, listCompanies, type Company } from '../../../api/companies';
import { ApiError } from '../../../api/researchRuns';
import { companyParts, financials, insiderLine, insiders, prices } from '../../../test/companyFixtures';
import { msReviewRunV3, msRunning } from '../../../test/fixtures';
import { toSymbols } from '../../../test/symbols';
import type { CompanyFinancials, CompanyParts } from '../../../types/company';
import type { ResearchSymbol } from '../../../types/research';
import CompanyPage from './CompanyPage';

vi.mock('../../../api/companies');

const COMPANIES: Company[] = [
  ['MSFT', 'Microsoft Corp', 'Nasdaq', 'Services-Prepackaged Software', 'WA', []],
  ['GOOGL', 'Alphabet Inc.', 'Nasdaq', null, 'CA', ['GOOG']],
];
type Answers = { [P in keyof CompanyParts]?: CompanyParts[P] | Error };
const refused = (status: number) => new ApiError(status, { code: 'X', message: '', retryable: false });

/** The page with these answers; the rest are the sample company's. */
function open(
  answers: Answers = {},
  { symbol = 'MSFT', lastRun, route = '/' }: { symbol?: string; lastRun?: ResearchSymbol | null; route?: string } = {},
) {
  const all: Answers = { ...companyParts(), ...answers };
  vi.mocked(getCompanyPart).mockImplementation((_symbol, part) => {
    const answer = all[part]!;
    return (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)) as never;
  });
  const onRun = vi.fn();
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[route]}>
        <CompanyPage symbol={symbol} lastRun={lastRun} onRun={onRun} starting={false} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { onRun, all, ...view };
}
const panel = (name: string) => screen.getByRole('region', { name });
const row = async (name: string) =>
  (await within(panel('Financials')).findByRole('rowheader', { name })).closest('tr')!;
const cells = async (name: string) => within(await row(name)).getAllByRole('cell').map((c) => c.textContent);
const money = (changes: Partial<CompanyFinancials>) => open({ financials: { ...financials, ...changes } });

describe('CompanyPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listCompanies).mockResolvedValue({ updated: '2026-12-24', companies: COMPANIES });
  });

  it('names the company, its details and the reader’s last run, and starts a run', async () => {
    const { onRun } = open({}, { lastRun: toSymbols([msReviewRunV3])[0] });
    expect(await screen.findByRole('heading', { level: 1, name: 'MSFT Microsoft Corp' })).toBeInTheDocument();
    expect(screen.getByText('Nasdaq · Services-Prepackaged Software · WA')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /· review$/ })).toHaveAttribute('href', `/app/research/${msReviewRunV3.run_id}`);
    await userEvent.click(screen.getByRole('button', { name: 'Run research' }));
    expect(onRun).toHaveBeenCalledOnce();
  });

  it('says that the newest run is still running, not how an older one ended', () => {
    open({}, { lastRun: toSymbols([{ ...msRunning, run_id: 'newer' }, msReviewRunV3])[0] });
    expect(screen.getByRole('link', { name: /· running$/ })).toHaveAttribute('href', '/app/research/newer');
  });

  it('claims nothing about earlier runs until it knows, and has a page for a symbol outside the list', async () => {
    const { unmount } = open({}, { symbol: 'SPY' });
    expect(screen.queryByText(/not researched/)).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'SPY' })).toBeInTheDocument();
    unmount();
    open({}, { symbol: 'GOOG', lastRun: null });
    expect(await screen.findByRole('heading', { level: 1, name: 'GOOG Alphabet Inc.' })).toBeInTheDocument();
    expect(screen.getByText('You have not researched GOOG yet')).toBeInTheDocument();
  });

  it('shows each panel as it loads, and keeps the others when one fails', async () => {
    const { all } = open({ filings: refused(503) });
    expect(within(panel('Price')).getByRole('status')).toHaveTextContent('Loading price history…');
    const failed = await within(panel('Filings')).findByRole('alert');
    expect(failed).toHaveTextContent('The filings could not be loaded.');
    expect(await cells('Revenue')).toHaveLength(5);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    // The server has spent its time limit already, so a second try is the reader's choice.
    expect(vi.mocked(getCompanyPart).mock.calls.filter(([, part]) => part === 'filings')).toHaveLength(1);

    all.filings = companyParts().filings;
    await userEvent.click(within(failed).getByRole('button', { name: 'Try again' }));
    expect(await within(panel('Filings')).findByRole('list', { name: 'Filings' })).toBeInTheDocument();
  });

  it('offers no second try where it cannot help', async () => {
    open({ prices: refused(404), financials: refused(404), filings: refused(403), insiders: refused(403) });
    expect(await screen.findByText('No price history found for this symbol.')).toBeInTheDocument();
    expect(await screen.findByText('Confirm your email address to see filings.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('uses no advice language', async () => {
    const { container } = open();
    await screen.findByRole('list', { name: 'Filings' });
    await screen.findByRole('group', { name: 'Insider filings' });
    await cells('Revenue');
    expect(container.textContent).not.toMatch(/\b(buy|sell|sold|bought|approved|rejected|recommend\w*)\b|confidence/i);
  });
});

describe('Price', () => {
  beforeEach(() => void vi.mocked(listCompanies).mockResolvedValue({ updated: '2026-12-24', companies: [] }));

  it('shows the last close, and the change over the chosen period against SPY', async () => {
    open();
    const price = panel('Price');
    expect(await within(price).findByText('$113.04')).toBeInTheDocument();
    expect(price).toHaveTextContent('$113.04 close, Dec 24, 2026');
    expect(within(price).getByRole('button', { name: '1Y' })).toHaveAttribute('aria-pressed', 'true');
    expect(price).toHaveTextContent(/Change since Dec 24, 2025, dividends included.*MSFT ▲ \+2\.4%.*SPY ▲ \+0\.6%/);
    expect(price).toHaveTextContent(/Source: Alpaca, read Dec 27, 2026/);

    await userEvent.click(within(price).getByRole('button', { name: '5Y' }));
    expect(price).toHaveTextContent(/Change since Dec 24, 2021.*MSFT ▲ \+13\.0%/);
    await userEvent.click(within(price).getByRole('button', { name: '3M' }));
    expect(price).toHaveTextContent(/Change since Sep 24, 2026/);
    // One download serves every period.
    expect(vi.mocked(getCompanyPart).mock.calls.filter(([, part]) => part === 'prices')).toHaveLength(1);
  });

  it('opens on the period in the address, and says when prices start later', async () => {
    open({ prices: prices(2) }, { route: '/?period=3Y' });
    expect(await screen.findByText(/Prices start on Dec 24, 2024/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '3Y' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('starts at the first close there is, keeps gaps, and compares SPY with nothing', async () => {
    const full = prices(1);
    const closes = full.closes.map((v, i) => (i < 2 || i === full.closes.length - 1 ? null : v));
    open({ prices: { ...full, symbol: 'SPY', closes, spy_closes: null } }, { symbol: 'SPY' });
    expect(await screen.findByText(/Change since Dec 26, 2025/)).toBeInTheDocument();
    expect(panel('Price')).toHaveTextContent('close, Dec 23, 2026');
    await userEvent.click(within(panel('Price')).getByRole('button', { name: 'Data table' }));
    expect(within(panel('Price')).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Date', 'SPY']);
    expect(within(panel('Price')).getAllByRole('row').at(-1)).toHaveTextContent('Dec 24, 2026—');
  });

  it('says when a period has no close', async () => {
    const full = prices(1);
    open({ prices: { ...full, closes: full.closes.map((v, i) => (i < 10 ? v : null)) } }, { route: '/?period=3M' });
    expect(await screen.findByText('No closing prices in this period.')).toBeInTheDocument();
  });
});

describe('Latest quarter and financials', () => {
  beforeEach(() =>
    void vi.mocked(listCompanies).mockResolvedValue({ updated: '2026-12-24', companies: COMPANIES }));

  it('compares the quarter with the year before, with no percentage from a loss', async () => {
    open();
    const quarter = panel('Latest quarter');
    expect(await within(quarter).findByText('$88.0B')).toBeInTheDocument();
    expect(quarter).toHaveTextContent('ended Sep 30, 2026');
    expect(quarter).toHaveTextContent('▲ +10.0% from $80.0B');
    expect(quarter).toHaveTextContent('▼ −2.4% from $41.0B');
    expect(quarter).toHaveTextContent('$30.0B from −$2.0B');
    expect(quarter).toHaveTextContent('$4.10No figure a year earlier');
    expect(quarter).toHaveTextContent('10-Q filed Oct 28, 2026');
  });

  it('shows five years, with growth, margin and a dash for what is missing', async () => {
    open();
    expect(await cells('Revenue')).toEqual(['$200.0B', '$210.0B', '$245.0B', '$280.0B', '$252.0B']);
    expect(await cells('Growth')).toEqual(['—Unavailable', '▲ +5.0%', '▲ +16.7%', '▲ +14.3%', '▼ −10.0%']);
    expect(await cells('Net margin')).toEqual(['35.0%', '34.3%', '35.9%', '35.7%', '35.7%']);
    expect(await cells('Diluted EPS')).toEqual(['—Unavailable', '—Unavailable', '$11.80', '$13.64', '$12.10']);
    expect(panel('Financials')).toHaveTextContent('newest 10-K filed Jul 29, 2026');
    expect(panel('Financials')).toHaveTextContent('EPS only for the years in the newest 10-K');
    expect(within(panel('Financials')).getAllByRole('columnheader').at(-1)).toHaveTextContent('Jun 2026');
    expect(screen.queryByText('Stale')).toBeNull();
  });

  it('names in one line what a bank never reports', async () => {
    money({ years: financials.years.map((y) => ({ ...y, gross_profit: null, operating_income: null, diluted_eps: null })) });
    expect(
      await screen.findByText('Not reported by Microsoft Corp: gross profit, operating income, Diluted EPS'),
    ).toBeInTheDocument();
    expect(within(panel('Financials')).queryByRole('rowheader', { name: 'Gross profit' })).toBeNull();
    expect(panel('Financials')).not.toHaveTextContent('EPS only for');
  });

  it('gives no growth over a missing year or from no revenue, and no margin without revenue', async () => {
    const [first, , third, fourth, fifth] = financials.years;
    money({ years: [first, third, { ...fourth, revenue: 0 }, fifth] });
    expect(await cells('Growth')).toEqual(['—Unavailable', '—Unavailable', '▼ −100.0%', '—Unavailable']);
    expect((await cells('Net margin'))[2]).toBe('—Unavailable');
  });

  it('marks old figures, and cash that includes restricted cash', async () => {
    money({ stale: true, cash_includes_restricted: true });
    expect(await screen.findByText('Stale')).toBeInTheDocument();
    expect(panel('Financials')).toHaveTextContent('cash includes restricted cash');
  });

  it.each<[string, Partial<CompanyFinancials>, string]>([
    ['a report the SEC has not published as data', { latest_quarter: null, newer_report_filed: '2026-11-05' }, 'A newer report was filed on Nov 5, 2026.'],
    ['a newer annual report', { latest_quarter: null }, 'The newest report is the annual one, under Financials.'],
    ['foreign-format accounts', { latest_quarter: null, years: [], status: 'foreign_format' }, 'Microsoft Corp files its accounts in a foreign format'],
    ['no accounts', { latest_quarter: null, years: [], status: 'none_reported' }, 'The SEC has no company accounts for this symbol.'],
  ])('says why there is no quarter: %s', async (_, changes, text) => {
    money(changes);
    await waitFor(() => expect(panel('Latest quarter')).toHaveTextContent(text));
    if (changes.years) expect(panel('Financials')).toHaveTextContent(text);
  });
});

describe('Filings and insider filings', () => {
  beforeEach(() => void vi.mocked(listCompanies).mockResolvedValue({ updated: '2026-12-24', companies: [] }));

  it('puts each filing in plain words, linked to the SEC', async () => {
    open();
    const links = within(await screen.findByRole('list', { name: 'Filings' })).getAllByRole('link');
    expect(links.map((a) => a.textContent?.replace('(opens the SEC website in a new tab)', ''))).toEqual([
      'Dec 10, 20268-KShareholder vote results',
      'Nov 2, 20268-KItem 9.99',
      'Oct 28, 202610-QQuarterly report',
      'Aug 14, 202610-KAnnual report (amended)',
      'Aug 3, 20268-KExhibits only',
    ]);
    expect(links[0]).toHaveAttribute('href', expect.stringContaining('https://www.sec.gov/'));
    expect(panel('Filings')).toHaveTextContent('5 in 12 months');
  });

  it('says when there are no filings', async () => {
    const { filings } = companyParts();
    open({ filings: { ...filings, items: [] }, insiders: { ...insiders, lines: [], filings_total: 0, filings_without_share_lines: 0 } });
    expect(await screen.findByText('No 8-K, 10-Q or 10-K filings since Dec 27, 2025.')).toBeInTheDocument();
    expect(await screen.findByText('No insider filings since Sep 28, 2026.')).toBeInTheDocument();
  });

  it('describes insider lines, and leaves a missing number out rather than showing zero', async () => {
    open();
    const table = within(await screen.findByRole('group', { name: 'Insider filings' })).getByRole('table');
    const [market, gift, unknown] = within(table).getAllByRole('row').slice(1);
    expect(market).toHaveTextContent('Dec 11, 2026');
    expect(within(market).getByText('Hood Amy E')).toBeInTheDocument();
    const text = (r: HTMLElement) => within(r).getAllByRole('cell').slice(1).map((c) => c.textContent);
    expect(text(market)).toEqual(['Market transaction Planned ahead', '− Disposed', '12,500', '$482.53', '$6.0M']);
    expect(gift).toHaveTextContent('Vanguard III LLC and 2 others');
    expect(text(gift)).toEqual(['Gift', '− Disposed', '250', '—Unavailable', '—Unavailable']);
    expect(unknown).toHaveTextContent('Dec 15, 2026');
    expect(text(unknown)[0]).toBe('Code Q Amended');
    expect(panel('Insider filings')).toHaveTextContent('9 Form 4 filings in 90 days');
    expect(panel('Insider filings')).toHaveTextContent('1 filing lists only options');
  });

  it('counts the filings not loaded yet and loads more on request', async () => {
    const { all } = open({ insiders: { ...insiders, lines: [], filings_total: 5, filings_without_share_lines: 0, filings_not_loaded: 5 } });
    expect(await screen.findByText('The insider filings could not be loaded in time.')).toBeInTheDocument();
    expect(panel('Insider filings')).toHaveTextContent('5 filings not loaded yet');
    all.insiders = { ...insiders, lines: [insiderLine()], filings_total: 5 };
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('group', { name: 'Insider filings' })).toBeInTheDocument();
    expect(screen.queryByText(/not loaded yet/)).toBeNull();
  });
});
