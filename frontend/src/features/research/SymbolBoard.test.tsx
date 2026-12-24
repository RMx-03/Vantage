import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import type { ResearchRun } from '../../types/research';
import { msftInformationalRunV3 } from '../../test/fixtures';
import { toSymbols } from '../../test/symbols';
import SymbolBoard from './SymbolBoard';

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
  render(
    <MemoryRouter initialEntries={['/app/research']}>
      <Where />
      <Routes>
        <Route
          path="/app/research"
          element={<SymbolBoard symbols={[]} loading={false} error={false} {...handlers} {...props} />}
        />
        <Route path="*" element={null} />
      </Routes>
    </MemoryRouter>,
  );
  return handlers;
}
const row = (symbol: string) => screen.getByRole('link', { name: symbol }).closest('tr')!;

describe('SymbolBoard', () => {
  it('shows one row per symbol, newest first, from its newest succeeded run', () => {
    board({
      symbols: toSymbols([
        run('MSFT', 'm2'),
        run('AAPL', 'a1', { last_close: 201.5 }),
        run('MSFT', 'm1', { last_close: 400, as_of: '2026-12-11T21:00:00Z' }),
      ]),
    });
    expect(screen.getByRole('heading', { level: 1, name: 'Your symbols' })).toBeInTheDocument();
    expect(screen.getAllByRole('link').map((l) => l.textContent)).toEqual(['MSFT', 'AAPL']);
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
    expect(headings).toEqual(['Symbol', 'Close · 1D', '1D', '5D', '20D', 'vs SPY 20D', 'As of', 'Status']);
    const cells = within(row('MSFT')).getAllByRole('cell').map((c) => c.textContent);
    expect(cells.slice(1, 5)).toEqual(['▲ +0.28%', '▲ +8.98%', '▼ −7.24%', '▼ −9.75%']);
  });

  it('shows the six most recent symbols and leads to all of them', async () => {
    const { onOpened } = board({ symbols: toSymbols(Array.from({ length: 12 }, (_, i) => run(`S${i}`, `r${i}`))) });
    expect(screen.getAllByRole('rowheader').map((h) => h.querySelector('a')?.textContent)).toEqual(['S0', 'S1', 'S2', 'S3', 'S4', 'S5']);
    expect(screen.getByText('6 most recent · From your saved runs, not live prices')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'View all 12' }));
    expect(screen.getByTestId('path')).toHaveTextContent('/app/research/symbols');
    expect(onOpened).toHaveBeenCalledOnce();
  });

  it('offers no full list, and no sorting, while every symbol fits', () => {
    board({ symbols: toSymbols(Array.from({ length: 6 }, (_, i) => run(`S${i}`, `r${i}`))) });
    expect(screen.getAllByRole('rowheader')).toHaveLength(6);
    expect(screen.queryByRole('link', { name: /View all/ })).toBeNull();
    expect(within(screen.getByRole('table')).queryByRole('button')).toBeNull();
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

  it.each(['the row', 'the link'])('opens the run once from a click on %s', async (target) => {
    const { onOpened } = board({ symbols: toSymbols([run('MSFT', 'm1')]) });
    await userEvent.click(target === 'the link' ? screen.getByRole('link') : within(row('MSFT')).getAllByRole('cell')[1]);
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
