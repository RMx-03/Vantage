import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  msAbstained,
  msFailed,
  msInsufficient,
  msReviewRunV3,
  msRunning,
  msftInformationalRunV3,
} from '../../../test/fixtures';
import { expectResearchOnlyCopy } from '../../../test/researchOnlyCopy';
import type { ResearchRun } from '../../../types/research';
import MetricsTable from './MetricsTable';

type Props = Partial<Parameters<typeof MetricsTable>[0]>;
const renderTable = (run: ResearchRun, props: Props = {}) =>
  render(<MetricsTable run={run} previous={null} selectedReason={null} {...props} />);

const rowOf = (label: string) => screen.getByText(label).closest('tr')!;

/** An earlier MS run whose 1-session return was 1.00%. */
const earlierMs: ResearchRun = {
  ...msReviewRunV3,
  run_id: 'earlier',
  metrics: msReviewRunV3.metrics.map((m) => (m.key === 'return_1_session' ? { ...m, value: 0.01 } : m)),
};

describe('MetricsTable', () => {
  it('names rows with the API label', () => {
    renderTable(msReviewRunV3);
    expect(screen.getByText('20-session return')).toBeInTheDocument();
    expect(screen.getByText('20-session excess return vs XLF')).toBeInTheDocument();
    expect(within(rowOf('20-session return')).getByText(/9\.52%/)).toBeInTheDocument();
  });

  it('groups rows in metricGroups order', () => {
    renderTable(msReviewRunV3);
    const rows = screen.getAllByRole('row').map((r) => r.textContent ?? '');
    const at = (text: string) => rows.findIndex((t) => t.startsWith(text));
    const headings = ['Price', 'Relative', 'Fundamentals', 'Macro', 'Evidence and checks'].map(at);
    expect(headings.every((i) => i > 0)).toBe(true);
    expect([...headings].sort((a, b) => a - b)).toEqual(headings);
    const vix = at('VIX close (Cboe)');
    expect(vix).toBeGreaterThan(headings[3]);
    expect(vix).toBeLessThan(headings[4]);
  });

  it('marks a reason metric with a severity rule and a non-colour cue', () => {
    renderTable(msReviewRunV3);
    const cell = screen.getByText('20-session annualized volatility').closest('td')!;
    expect(cell).toHaveClass('border-l-2', 'border-sev-warn');
    expect(within(cell).getByText(/Flagged by ELEVATED_VOLATILITY/)).toBeInTheDocument();
    expect(screen.getByText('20-session return').closest('td')).not.toHaveClass('border-l-2');
  });

  it('highlights the selected reason metrics and selects a reason from its row', async () => {
    const onSelectReason = vi.fn();
    const { rerender } = renderTable(msReviewRunV3, { onSelectReason });
    const button = within(rowOf('20-session annualized volatility')).getByRole('button');
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(button);
    expect(onSelectReason).toHaveBeenCalledWith('ELEVATED_VOLATILITY');

    rerender(
      <MetricsTable
        run={msReviewRunV3}
        previous={null}
        selectedReason="ELEVATED_VOLATILITY"
        onSelectReason={onSelectReason}
      />,
    );
    expect(within(rowOf('20-session annualized volatility')).getByRole('button')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(rowOf('20-session annualized volatility')).toHaveClass('bg-surface-container-highest');
  });

  it('keeps the severity icon outside the truncating label, so a narrow column never cuts it', () => {
    renderTable(msReviewRunV3, { narrow: true, onSelectReason: vi.fn() });
    const text = screen.getByText('20-session annualized volatility');
    const icon = within(rowOf('20-session annualized volatility')).getByText('warning');
    expect(text).toHaveClass('truncate');
    expect(text).not.toContainElement(icon);
    expect(icon).toHaveClass('shrink-0');
    // The label still leads, as in A and D.
    expect(text.compareDocumentPosition(icon) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('scrolls the selected reason’s first row into view', () => {
    const scroll = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scroll;
    try {
      const { rerender } = renderTable(msReviewRunV3);
      expect(scroll).not.toHaveBeenCalled();
      rerender(<MetricsTable run={msReviewRunV3} previous={null} selectedReason="ELEVATED_VOLATILITY" />);
      expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
      expect(scroll.mock.contexts.at(-1)).toBe(rowOf('20-session annualized volatility'));
    } finally {
      // @ts-expect-error jsdom has no scrollIntoView; restore that
      delete window.HTMLElement.prototype.scrollIntoView;
    }
  });

  it('keeps a reason metric the run lacks as a Not configured row', () => {
    renderTable(msftInformationalRunV3);
    const row = rowOf('price_crosscheck_max_deviation');
    expect(within(row).getByText('Not configured')).toBeInTheDocument();
    expect(row.querySelector('td')).toHaveClass('border-l-2', 'border-sev-info');
  });

  it('shows a caution chip on fiscal-year metrics older than 18 months and keeps the value', () => {
    renderTable(msReviewRunV3);
    const row = rowOf('Fiscal-year revenue growth');
    expect(within(row).getByText('Old FY')).toBeInTheDocument();
    expect(row).toHaveTextContent('+5.48%');
    expect(screen.getAllByText('Old FY')).toHaveLength(2);
  });

  it('shows no caution chip for a recent fiscal year', () => {
    renderTable(msftInformationalRunV3);
    expect(screen.queryByText('Old FY')).not.toBeInTheDocument();
  });

  it('shows Δ prev only when an earlier run exists', () => {
    renderTable(msReviewRunV3);
    expect(screen.queryByText('Δ prev')).not.toBeInTheDocument();
  });

  it('shows the change against the earlier run', () => {
    renderTable(msReviewRunV3, { previous: earlierMs });
    expect(screen.getByRole('columnheader', { name: 'Δ prev' })).toBeInTheDocument();
    expect(within(rowOf('1-session return')).getByText('+0.99pt')).toBeInTheDocument();
  });

  it('narrow hides the Win and Δ cells and puts them in the row title', () => {
    renderTable(msReviewRunV3, { previous: earlierMs, narrow: true });
    expect(screen.queryByRole('columnheader', { name: 'Win' })).not.toBeInTheDocument();
    expect(screen.queryByText('+0.99pt')).not.toBeInTheDocument();
    const title = rowOf('1-session return').getAttribute('title');
    expect(title).toContain('window 1s');
    expect(title).toContain('Δ prev +0.99pt');
  });

  it('narrow leads each row title with the full label, so truncated look-alikes stay distinct', () => {
    renderTable(msReviewRunV3, { previous: earlierMs, narrow: true });
    const spy = rowOf('20-session excess return vs SPY').getAttribute('title')!;
    const sector = rowOf('20-session excess return vs XLF').getAttribute('title')!;
    expect(spy).toMatch(/^20-session excess return vs SPY · /);
    expect(sector).toMatch(/^20-session excess return vs XLF · /);
    expect(spy).not.toBe(sector);
    expect(sector).toContain('window 20s');
  });

  it('shows the window column when wide', () => {
    renderTable(msReviewRunV3);
    expect(screen.getByRole('columnheader', { name: 'Win' })).toBeInTheDocument();
    expect(within(rowOf('20-session return')).getByText('20s')).toBeInTheDocument();
  });

  it('can show only some groups', () => {
    renderTable(msReviewRunV3, { groups: ['price', 'relative'] });
    expect(screen.getByText('20-session return')).toBeInTheDocument();
    expect(screen.queryByText('VIX close (Cboe)')).not.toBeInTheDocument();
  });

  it('keeps the header sticky and labels truncating inside the panel', () => {
    const { container } = renderTable(msReviewRunV3);
    expect(container.querySelector('thead')).toHaveClass('sticky', 'top-0', 'bg-surface-container-low');
    expect(screen.getByText('20-session return').closest('td')).toHaveClass('w-full', 'max-w-0', 'truncate');
  });

  it('shows Unavailable, never zero, for a missing value', () => {
    renderTable(msInsufficient);
    expect(within(rowOf('20-session return')).getByText('Unavailable')).toBeInTheDocument();
  });

  it('keeps the FRED and volatility notices', () => {
    renderTable(msReviewRunV3);
    expect(screen.getByText(/uses the FRED® API/)).toBeInTheDocument();
    expect(screen.getByText(/not portfolio risk/)).toBeInTheDocument();
  });

  it.each([
    ['review', msReviewRunV3],
    ['informational', msftInformationalRunV3],
    ['insufficient', msInsufficient],
    ['abstained', msAbstained],
    ['running', msRunning],
    ['failed', msFailed],
  ])('renders the %s state with research-only copy', (_, run) => {
    const { container } = renderTable(run);
    expectResearchOnlyCopy(container, run);
  });

  it('says so when the run has no metrics', () => {
    renderTable(msFailed);
    expect(screen.getByText('No quantitative metrics computed for this run.')).toBeInTheDocument();
  });

  it('writes a non-fresh quality state beside its dot and leaves fresh rows to the dot alone', () => {
    const run = {
      ...msReviewRunV3,
      metrics: msReviewRunV3.metrics.map((m) =>
        m.key === 'return_1_session' ? { ...m, quality: 'stale' } : m.key === 'return_5_sessions' ? { ...m, quality: 'fresh' } : m,
      ),
    } as ResearchRun;
    renderTable(run);
    expect(within(rowOf('1-session return')).getByText('stale')).toBeInTheDocument();
    expect(within(rowOf('5-session return')).queryByText('fresh')).not.toBeInTheDocument();
  });
});
