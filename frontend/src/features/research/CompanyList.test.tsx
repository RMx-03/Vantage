import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { keepListPlace } from '../../lib/tabState';
import { ApiError } from '../../api/researchRuns';
import { listCompanies } from '../../api/companies';
import CompanyList from './CompanyList';
import type { ListSize } from './ListBox';

vi.mock('../../api/companies');

const COMPANIES = [
  ['AAPL', 'Apple Inc.', 'Nasdaq', 'Electronic Computers', 'CA', []],
  ['GOOGL', 'Alphabet Inc.', 'Nasdaq', 'Services-Computer Programming', 'CA', ['GOOG', 'GOOGM']],
  ['JPM', 'JPMORGAN CHASE & CO', 'NYSE', 'National Commercial Banks', 'NY', []],
  ['CSCO', 'CISCO SYSTEMS, INC.', 'Nasdaq', 'Computer Communications Equipment', 'CA', []],
  ['C', 'CITIGROUP INC', 'NYSE', 'National Commercial Banks', 'NY', []],
  ['NEWC', 'New Co', 'NYSE', null, null, []],
];
const answer = (companies: unknown = COMPANIES) =>
  vi.mocked(listCompanies).mockResolvedValue({ updated: '2026-12-24', companies } as Awaited<ReturnType<typeof listCompanies>>);

const Address = () => <i data-testid="address">{useLocation().pathname}</i>;
const address = () => screen.getByTestId('address').textContent;

function list(ownerId = 'user-a', client = new QueryClient({ defaultOptions: { queries: { retry: false } } }), size: ListSize = 'half') {
  const onOpened = vi.fn();
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CompanyList ownerId={ownerId} onOpened={onOpened} size={size} />
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { onOpened, client, ...view };
}
const tickers = () => screen.getAllByRole('rowheader').map((h) => h.textContent);
const filter = () => screen.getByRole('searchbox', { name: 'Filter companies' });
const scroller = () => screen.getByRole('table').parentElement!;

describe('CompanyList', () => {
  beforeEach(() => {
    sessionStorage.clear();
    answer();
  });

  it('lists each company with its basic details, the source and the date', async () => {
    list();
    const row = (await screen.findByRole('link', { name: 'AAPL' })).closest('tr')!;
    expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual([
      'Apple Inc.Nasdaq · Electronic Computers',
      'Nasdaq',
      'Electronic Computers',
      'CA',
    ]);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Ticker',
      'Company',
      'Exchange',
      'Industry',
      'Headquarters',
    ]);
    expect(screen.getByRole('heading', { level: 2, name: 'US-listed companies' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('6 companies');
    expect(screen.getByText(/Source: SEC · updated Dec 24, 2026/)).toBeVisible();
  });

  it('is only its title bar, with the icon to expand it, while the other list is at full size', async () => {
    list('user-a', undefined, 'bar');
    expect(await screen.findByText('6 companies')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Expand US-listed companies' })).toHaveAttribute('href', '/app/research/companies');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByText(/Source: SEC/)).toBeNull();
  });

  it('shows a dash for a missing detail', async () => {
    list();
    const row = (await screen.findByRole('link', { name: 'NEWC' })).closest('tr')!;
    expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual([
      'New CoNYSE',
      'NYSE',
      '—Unavailable',
      '—Unavailable',
    ]);
  });

  it('opens a company’s page from its link or anywhere in its row', async () => {
    const { onOpened } = list();
    await userEvent.click(await screen.findByRole('link', { name: 'JPM' }));
    expect(address()).toBe('/app/research/companies/JPM');
    await userEvent.click(screen.getByText('Apple Inc.'));
    expect(address()).toBe('/app/research/companies/AAPL');
    expect(onOpened).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['c', ['C', 'CSCO', 'AAPL', 'GOOGL', 'JPM', 'NEWC']], // that ticker, then its prefix, then the rest
    ['citi', ['C']],
    [' NATIONAL commercial ', ['JPM', 'C']],
    ['goo', ['GOOGL']],
  ])('filters by %j', async (query, expected) => {
    list();
    await screen.findByRole('table');
    await userEvent.type(filter(), query);
    expect(tickers()).toEqual(expected);
  });

  it('finds a company by another ticker, and opens the one that was typed', async () => {
    list();
    await screen.findByRole('table');
    await userEvent.type(filter(), 'GOOG');
    expect(tickers()).toEqual(['GOOG']);
    expect(screen.getByText('also GOOGL, GOOGM')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'GOOG' }));
    expect(address()).toBe('/app/research/companies/GOOG');
    expect(screen.getByRole('status')).toHaveTextContent('1 of 6 companies');
    await userEvent.clear(filter());
    await userEvent.type(filter(), 'alphabet');
    expect(screen.queryByText(/^also /)).not.toBeInTheDocument();
  });

  it('says when nothing matches, and that any ticker can still be searched', async () => {
    list();
    await screen.findByRole('table');
    await userEvent.type(filter(), 'zzzz');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByText(/No company matches/)).toHaveTextContent('any US ticker in the search box above');
  });

  it('offers a retry when the list cannot be loaded', async () => {
    vi.mocked(listCompanies).mockRejectedValue(new Error('offline'));
    list();
    expect(await screen.findByRole('alert')).toHaveTextContent('The company list could not be loaded.');
    answer();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'AAPL' })).toBeVisible();
  });

  it('says when no list has been stored yet, without an error', async () => {
    vi.mocked(listCompanies).mockRejectedValue(new ApiError(404, { code: 'NOT_FOUND', message: '', retryable: false }));
    list();
    expect(await screen.findByText('The company list is not available yet.')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('adds rows as the list is scrolled, and starts a new filter at the top', async () => {
    const many = Array.from({ length: 250 }, (_, i) => [`T${i}`, `Company ${i}`, 'NYSE', 'Banks', 'NY', []]);
    answer(many);
    list();
    await screen.findByRole('table');
    expect(tickers()).toHaveLength(100);
    expect(screen.getByRole('table')).toHaveAttribute('aria-rowcount', '251');
    fireEvent.scroll(scroller(), { target: { scrollTop: 3000 } });
    expect(tickers()).toHaveLength(200);
    await userEvent.type(filter(), 'company');
    expect(tickers()).toHaveLength(100);
    expect(scroller().scrollTop).toBe(0);
    await userEvent.clear(filter());
    expect(tickers()).toHaveLength(100);
    expect(scroller().scrollTop).toBe(0); // not where the unfiltered list was before the filter
  });

  it('filters when the browser refuses to store anything', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    list();
    await screen.findByRole('table');
    await userEvent.type(filter(), 'citi');
    expect(filter()).toHaveValue('citi');
    expect(tickers()).toEqual(['C']);
    setItem.mockRestore();
  });

  it('comes back with its filter and place, for the same owner only', async () => {
    const many = Array.from({ length: 250 }, (_, i) => [`T${i}`, `Company ${i}`, 'NYSE', 'Banks', 'NY', []]);
    answer(many);
    const first = list();
    await screen.findByRole('table');
    await userEvent.type(filter(), 'company');
    fireEvent.scroll(scroller(), { target: { scrollTop: 6000 } });
    first.unmount();

    const second = list('user-a', first.client);
    expect(filter()).toHaveValue('company');
    await waitFor(() => expect(scroller().scrollTop).toBe(6000));
    second.unmount();

    sessionStorage.clear();
    keepListPlace('companies', null);
    const fresh = list('user-a', first.client);
    expect(filter()).toHaveValue('');
    expect(scroller().scrollTop).toBe(0);
    fresh.unmount();

    list('user-b', first.client);
    expect(filter()).toHaveValue('');
    expect(scroller().scrollTop).toBe(0);
  });
});
