import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { listCompanies } from '../../api/companies';
import { keepListPlace } from '../../lib/tabState';
import type { ResearchRun } from '../../types/research';
import { msftInformationalRunV3 } from '../../test/fixtures';
import { toSymbols } from '../../test/symbols';
import SymbolBoard from './SymbolBoard';

vi.mock('../../api/companies');

const run = (symbol: string, id: string, over: Partial<ResearchRun> = {}): ResearchRun => ({
  ...msftInformationalRunV3,
  symbol,
  run_id: id,
  as_of: '2026-12-23T21:00:00Z',
  last_close: 460.21,
  ...over,
});
const failed: Partial<ResearchRun> = { workflow_status: 'failed', research_status: 'failed', metrics: [], last_close: null };
const running: Partial<ResearchRun> = { workflow_status: 'running', research_status: null, as_of: null, metrics: [], last_close: null };

function Where() {
  const navigate = useNavigate();
  return (
    <>
      <p data-testid="path">{useLocation().pathname}</p>
      <button type="button" onClick={() => navigate(-1)}>
        Browser back
      </button>
    </>
  );
}

function board(props: Partial<ComponentProps<typeof SymbolBoard>> = {}) {
  const handlers = { onRetry: vi.fn(), onPickExample: vi.fn(), onOpened: vi.fn() };
  const view = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/app/research']}>
        <Where />
        <Routes>
          <Route
            path="/app/research"
            element={
              <SymbolBoard ownerId="user-a" size="half" symbols={[]} loading={false} error={false} {...handlers} {...props} />
            }
          />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...handlers, ...view };
}
const many = (n: number) => toSymbols(Array.from({ length: n }, (_, i) => run(`S${i}`, `r${i}`)));
const FOUR = toSymbols([
  run('TSLA', 't1', running),
  run('MSFT', 'm1', { as_of: '2026-12-10T21:00:00Z', research_status: 'review' }),
  run('AAPL', 'a2', { as_of: '2026-12-22T21:00:00Z' }),
  run('JPM', 'j1', { as_of: '2026-12-23T21:00:00Z' }),
  run('AAPL', 'a1', { as_of: '2026-12-21T21:00:00Z' }),
]);
const listed = () => screen.queryAllByRole('rowheader').map((h) => h.querySelector('a')!.textContent);
const heading = (name: string) => screen.getByRole('button', { name });
const filter = () => screen.getByRole('searchbox', { name: 'Filter your symbols' });
const scroller = () => screen.getByRole('table').parentElement!;
const row = (symbol: string) => screen.getByRole('link', { name: symbol }).closest('tr')!;

describe('SymbolBoard', () => {
  beforeEach(() => {
    sessionStorage.clear();
    keepListPlace('symbols', null);
    vi.mocked(listCompanies).mockResolvedValue({
      updated: '2026-12-24',
      companies: [
        ['AAPL', 'Apple Inc.', 'Nasdaq', null, null, []],
        ['JPM', 'JPMORGAN CHASE & CO', 'NYSE', null, null, []],
      ],
    });
  });

  it('shows one row per symbol, newest first, from its newest succeeded run', () => {
    board({
      symbols: toSymbols([
        run('MSFT', 'm2'),
        run('AAPL', 'a1', { last_close: 201.5 }),
        run('MSFT', 'm1', { last_close: 400, as_of: '2026-12-11T21:00:00Z' }),
      ]),
    });
    expect(screen.getByRole('heading', { level: 1, name: 'Your symbols' })).toBeInTheDocument();
    expect(listed()).toEqual(['MSFT', 'AAPL']);
    expect(row('MSFT')).toHaveTextContent('$460.21');
    expect(row('MSFT')).toHaveTextContent('Dec 23, 2026');
    expect(row('MSFT')).toHaveTextContent('informational');
    expect(row('MSFT')).not.toHaveTextContent('$400.00');
  });

  it('shows each return as a signed value under its heading', () => {
    const metrics = msftInformationalRunV3.metrics.map((m) =>
      m.key === 'return_1_session'
        ? { ...m, value: 0.0028 }
        : m.key === 'return_5_sessions'
          ? { ...m, value: 0.0898 }
          : m.key === 'return_20_sessions'
            ? { ...m, value: -0.0724 }
            : m.key === 'excess_return_20_vs_spy'
              ? { ...m, value: -0.0975 }
              : m,
    );
    board({ symbols: toSymbols([run('MSFT', 'm1', { metrics })]) });
    const headings = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headings).toEqual(['Symbol', 'Close · 1D', '1D', '5D', '20D', 'vs SPY 20D', 'As of', 'Runs', 'Status']);
    const cells = within(row('MSFT')).getAllByRole('cell').map((c) => c.textContent);
    expect(cells.slice(1, 5)).toEqual(['▲ +0.28%', '▲ +8.98%', '▼ −7.24%', '▼ −9.75%']);
  });

  it('lists every symbol in its own scroll box, adding rows as it is scrolled', () => {
    board({ symbols: many(250) });
    expect(screen.getByRole('status')).toHaveTextContent(/^250$/);
    expect(listed()).toHaveLength(100);
    expect(screen.getByRole('table')).toHaveAttribute('aria-rowcount', '251');
    fireEvent.scroll(scroller(), { target: { scrollTop: 3000 } });
    expect(listed()).toHaveLength(200);
  });

  it.each([
    ['half', 'Expand Your symbols', '/app/research/symbols'],
    ['bar', 'Expand Your symbols', '/app/research/symbols'],
    ['full', 'Show both lists', '/app/research'],
  ] as const)('at %s size offers one icon to change it', (size, name, to) => {
    board({ symbols: FOUR, size });
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', to);
    expect(screen.getByRole('link', { name })).toHaveAttribute('title', name);
  });

  it('is only its title bar while the other list is at full size', () => {
    board({ symbols: FOUR, size: 'bar' });
    expect(screen.getByRole('heading', { level: 1, name: 'Your symbols' })).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('counts the runs of a symbol', () => {
    board({ symbols: FOUR });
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
    board({ symbols: FOUR });
    expect(listed()).toEqual(['TSLA', 'MSFT', 'AAPL', 'JPM']);
    await userEvent.click(heading(name));
    expect(listed()).toEqual(first);
    expect(heading(name).closest('th')).toHaveAttribute('aria-sort', direction);
    expect(heading(name)).toHaveFocus();
    await userEvent.click(heading(name));
    expect(listed()).toEqual(second);
    await userEvent.click(heading(name));
    expect(listed()).toEqual(['TSLA', 'MSFT', 'AAPL', 'JPM']);
    expect(heading(name).closest('th')).not.toHaveAttribute('aria-sort');
  });

  it('does not sort by returns or close, whose dates differ', () => {
    board({ symbols: FOUR });
    const sortable = within(screen.getByRole('table')).getAllByRole('button').map((b) => b.textContent);
    expect(sortable).toEqual(['Symbol', 'As of', 'Runs', 'Status']);
  });

  it('filters by symbol or company name', async () => {
    board({ symbols: FOUR });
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
    board({ symbols: FOUR });
    await userEvent.type(filter(), 'aap');
    expect(listed()).toEqual(['AAPL']);
  });

  it('comes back filtered, sorted and where it was left, for the same owner only', async () => {
    const first = board({ symbols: many(250) });
    await userEvent.type(filter(), 's');
    await userEvent.click(heading('Symbol'));
    fireEvent.scroll(scroller(), { target: { scrollTop: 3000 } });
    const left = listed();
    expect(left).toHaveLength(200);
    first.unmount();

    const second = board({ symbols: many(250), size: 'full' });
    expect(filter()).toHaveValue('s');
    expect(listed()).toEqual(left);
    await waitFor(() => expect(scroller().scrollTop).toBe(3000));
    // A new order starts at its first rows.
    await userEvent.click(heading('Symbol'));
    expect(scroller().scrollTop).toBe(0);
    expect(listed()).toHaveLength(100);
    second.unmount();

    board({ symbols: many(250), ownerId: 'user-b' });
    expect(filter()).toHaveValue('');
    expect(listed().slice(0, 3)).toEqual(['S0', 'S1', 'S2']);
  });

  it.each([
    ['failed', failed, 'newer run failed'],
    ['running', running, 'newer run running'],
  ])('keeps the last completed values and date when the newest run is %s, and says so', async (_n, over, label) => {
    board({ symbols: toSymbols([run('MSFT', 'm2', over), run('MSFT', 'm1', { as_of: '2026-12-11T21:00:00Z' })]) });
    expect(row('MSFT')).toHaveTextContent('$460.21');
    expect(row('MSFT')).toHaveTextContent('Dec 11, 2026');
    expect(row('MSFT')).toHaveTextContent(label);
    await userEvent.click(screen.getByRole('link', { name: 'MSFT' }));
    expect(screen.getByTestId('path')).toHaveTextContent('/app/research/m1');
  });

  it('shows dashes, never zero, for a symbol with no completed run, and opens its newest run', async () => {
    board({ symbols: toSymbols([run('MSFT', 'm1', failed)]) });
    const cells = within(row('MSFT')).getAllByRole('cell').map((c) => c.textContent);
    expect(cells.slice(1, 5)).toEqual(Array(4).fill('—Unavailable'));
    expect(row('MSFT')).toHaveTextContent('failed');
    expect(row('MSFT')).not.toHaveTextContent('newer');
    await userEvent.click(screen.getByRole('link', { name: 'MSFT' }));
    expect(screen.getByTestId('path')).toHaveTextContent('/app/research/m1');
  });

  it('shows a dash for a close an older server does not send', () => {
    board({ symbols: toSymbols([run('MSFT', 'm1', { last_close: undefined })]) });
    expect(within(row('MSFT')).getAllByRole('cell')[0]).toHaveTextContent('—');
  });

  it('marks values that are not fresh', () => {
    const metrics = msftInformationalRunV3.metrics.map((m) =>
      m.key === 'return_1_session' ? { ...m, quality: 'partial' as const } : m,
    );
    const data_quality = { ...msftInformationalRunV3.data_quality!, prices: 'stale' as const };
    board({ symbols: toSymbols([run('MSFT', 'm1', { metrics, data_quality })]) });
    const cells = within(row('MSFT')).getAllByRole('cell');
    expect(cells[0]).toHaveTextContent('stale');
    expect(cells[1]).toHaveTextContent('partial');
    expect(cells[2]).not.toHaveTextContent(/partial|stale/);
  });

  it('keeps its place when a click comes before the browser has reported the scroll', async () => {
    const first = board({ symbols: many(50) });
    scroller().scrollTop = 900;
    await userEvent.click(screen.getByRole('link', { name: 'S30' }));
    first.unmount();
    board({ symbols: many(50) });
    expect(scroller().scrollTop).toBe(900);
  });

  it.each(['the row', 'the link'])('opens the run once from a click on %s', async (target) => {
    const { onOpened } = board({ symbols: toSymbols([run('MSFT', 'm1')]) });
    await userEvent.click(target === 'the link' ? screen.getByRole('link', { name: 'MSFT' }) : within(row('MSFT')).getAllByRole('cell')[1]);
    expect(screen.getByTestId('path')).toHaveTextContent('/app/research/m1');
    expect(onOpened).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(screen.getByTestId('path')).toHaveTextContent(/research$/);
  });

  it('explains the page and offers example symbols, without prices, before any run', async () => {
    const { onPickExample } = board();
    expect(screen.getByText(/Enter a US ticker or company above/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'NVDA' }));
    expect(onPickExample).toHaveBeenCalledWith('NVDA');
  });

  it('says it is loading, and does not claim there are no runs', () => {
    board({ loading: true });
    expect(screen.getByText('Loading your saved runs…')).toBeInTheDocument();
    expect(screen.queryByText(/Enter a US ticker or company above/)).toBeNull();
  });

  it('reports a load failure and retries', async () => {
    const { onRetry } = board({ error: true });
    expect(screen.getByRole('alert')).toHaveTextContent('Your saved runs could not be loaded.');
    expect(screen.queryByText(/Enter a US ticker or company above/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
