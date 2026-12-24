import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listCompanies } from '../../api/companies';
import { msftInformationalRunV3 } from '../../test/fixtures';
import { toSymbols } from '../../test/symbols';
import type { ResearchRun, ResearchSymbol } from '../../types/research';
import AllSymbols from './AllSymbols';

vi.mock('../../api/companies');

const run = (symbol: string, over: Partial<ResearchRun> = {}): ResearchRun => ({
  ...msftInformationalRunV3,
  symbol,
  run_id: `run-${symbol}`,
  as_of: '2026-12-22T21:00:00Z',
  ...over,
});
const FOUR = toSymbols([
  run('TSLA', { workflow_status: 'running', research_status: null, as_of: null }),
  run('MSFT', { as_of: '2026-12-10T21:00:00Z', research_status: 'review' }),
  run('AAPL'),
  run('JPM', { as_of: '2026-12-23T21:00:00Z' }),
  run('AAPL', { run_id: 'older' }),
]);
const many = (n: number) => toSymbols(Array.from({ length: n }, (_, i) => run(`S${i}`)));

function Where() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <p data-testid="url">{pathname + search}</p>
      <button type="button" onClick={() => navigate(-1)}>
        Browser back
      </button>
    </>
  );
}
function list(symbols: ResearchSymbol[], route = '/app/research/symbols') {
  const handlers = { onRetry: vi.fn(), onPickExample: vi.fn(), onOpened: vi.fn() };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[route]}>
        <Where />
        <Routes>
          <Route path="/app/research/symbols" element={<AllSymbols symbols={symbols} loading={false} error={false} {...handlers} />} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return handlers;
}
const listed = () => screen.queryAllByRole('rowheader').map((h) => h.querySelector('a')!.textContent);
const heading = (name: string) => screen.getByRole('button', { name });
const filter = () => screen.getByRole('searchbox', { name: 'Filter your symbols' });

describe('AllSymbols', () => {
  beforeEach(() => {
    vi.mocked(listCompanies).mockResolvedValue({
      updated: '2026-12-24',
      companies: [
        ['AAPL', 'Apple Inc.', 'Nasdaq', null, null, []],
        ['JPM', 'JPMORGAN CHASE & CO', 'NYSE', null, null, []],
      ],
    });
  });

  it('lists every symbol, 25 at a time', async () => {
    list(many(37));
    expect(listed()).toHaveLength(25);
    expect(screen.getByText('Showing 25 of 37')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show 12 more' }));
    expect(listed()).toHaveLength(37);
    expect(screen.queryByRole('button', { name: /more$/ })).toBeNull();
  });

  it('counts the runs of a symbol', () => {
    list(FOUR);
    const row = screen.getByRole('link', { name: 'AAPL' }).closest('tr')!;
    expect(within(row).getAllByRole('cell')[6]).toHaveTextContent(/^2$/);
  });

  it.each([
    ['Symbol', ['AAPL', 'JPM', 'MSFT', 'TSLA'], ['TSLA', 'MSFT', 'JPM', 'AAPL'], 'ascending'],
    // A symbol without a completed run has no date, so it stays last.
    ['As of', ['JPM', 'AAPL', 'MSFT', 'TSLA'], ['MSFT', 'AAPL', 'JPM', 'TSLA'], 'descending'],
    ['Runs', ['AAPL', 'TSLA', 'MSFT', 'JPM'], ['TSLA', 'MSFT', 'JPM', 'AAPL'], 'descending'],
    ['Status', ['AAPL', 'JPM', 'MSFT', 'TSLA'], ['TSLA', 'MSFT', 'AAPL', 'JPM'], 'ascending'],
  ])('sorts by %s, reverses, and returns to the newest runs first', async (name, first, second, direction) => {
    list(FOUR);
    expect(listed()).toEqual(['TSLA', 'MSFT', 'AAPL', 'JPM']);
    await userEvent.click(heading(name));
    expect(listed()).toEqual(first);
    expect(heading(name).closest('th')).toHaveAttribute('aria-sort', direction);
    await userEvent.click(heading(name));
    expect(listed()).toEqual(second);
    await userEvent.click(heading(name));
    expect(listed()).toEqual(['TSLA', 'MSFT', 'AAPL', 'JPM']);
    expect(heading(name).closest('th')).not.toHaveAttribute('aria-sort');
  });

  it('does not sort by returns or close, whose dates differ', () => {
    list(FOUR);
    const sortable = within(screen.getByRole('table')).getAllByRole('button').map((b) => b.textContent);
    expect(sortable).toEqual(['Symbol', 'As of', 'Runs', 'Status']);
  });

  it('filters by symbol or company name', async () => {
    list(FOUR);
    await userEvent.type(filter(), 'ms');
    expect(listed()).toEqual(['MSFT']);
    expect(screen.getByRole('status')).toHaveTextContent('1 of 4');
    await userEvent.clear(filter());
    await userEvent.type(filter(), 'morgan');
    expect(listed()).toEqual(['JPM']);
    await userEvent.type(filter(), 'zz');
    expect(screen.getByText('None of your symbols matches.')).toBeInTheDocument();
  });

  it('still filters by symbol without the company list', async () => {
    vi.mocked(listCompanies).mockRejectedValue(new Error('offline'));
    list(FOUR);
    await userEvent.type(filter(), 'aap');
    expect(listed()).toEqual(['AAPL']);
  });

  it('comes back filtered, sorted and as long as it was left', async () => {
    const { onOpened } = list(many(80));
    await userEvent.type(filter(), 's');
    await userEvent.click(heading('Symbol'));
    await userEvent.click(screen.getByRole('button', { name: 'Show 25 more' }));
    const left = listed();
    expect(left).toHaveLength(50);
    await userEvent.click(screen.getByRole('link', { name: left[40]! }));
    expect(screen.getByTestId('url')).toHaveTextContent(`/app/research/run-${left[40]}`);
    expect(onOpened).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(filter()).toHaveValue('s');
    expect(listed()).toEqual(left);
  });

  it('ignores an address it cannot read', () => {
    list(FOUR, '/app/research/symbols?sort=toString-asc&show=-3');
    expect(listed()).toEqual(['TSLA', 'MSFT', 'AAPL', 'JPM']);
  });

  it('explains itself before any run', () => {
    list([]);
    expect(screen.getByText(/Enter a US ticker or company above/)).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });
});
