import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { msInsufficient, msReviewRunV3 } from '../../../test/fixtures';
import type { ResearchRun } from '../../../types/research';
import MetricsSheet from './MetricsSheet';

const cellOf = (label: string) => screen.getByText(label).closest<HTMLElement>('[data-metric-key]')!;

describe('MetricsSheet', () => {
  it('renders every metric exactly once, under its API label', () => {
    const { container } = render(<MetricsSheet run={msReviewRunV3} previous={null} selectedReason={null} />);
    const keys = [...container.querySelectorAll('[data-metric-key]')].map((c) => c.getAttribute('data-metric-key'));
    expect(keys.toSorted()).toEqual(msReviewRunV3.metrics.map((m) => m.key).toSorted());
    for (const m of msReviewRunV3.metrics) expect(screen.getAllByText(m.label)).toHaveLength(1);
  });

  it('keeps the full label, key and window in the cell title, and Δ prev when there is an earlier run', () => {
    const earlier: ResearchRun = {
      ...msReviewRunV3,
      metrics: msReviewRunV3.metrics.map((m) =>
        m.key === 'annualized_volatility_20' ? { ...m, value: 0.3 } : m,
      ),
    };
    render(<MetricsSheet run={msReviewRunV3} previous={earlier} selectedReason={null} />);
    expect(cellOf('20-session annualized volatility').title).toMatch(
      /^20-session annualized volatility · annualized_volatility_20 · window 20s · Δ prev \+\d+\.\d\dpt · ELEVATED_VOLATILITY$/,
    );
  });

  it('draws the severity rule on the left edge only, with an icon twin', () => {
    render(<MetricsSheet run={msReviewRunV3} previous={null} selectedReason={null} />);
    const cell = cellOf('20-session annualized volatility');
    expect(cell).toHaveClass('border-l-2', 'border-l-sev-warn');
    expect(within(cell).getByText('Flagged by ELEVATED_VOLATILITY')).toBeInTheDocument();
    expect(cellOf('1-session return')).not.toHaveClass('border-l-2');
  });

  it('shows a quality dot, and the quality in words when it is not fresh', () => {
    render(<MetricsSheet run={msInsufficient} previous={null} selectedReason={null} />);
    const partial = cellOf('20-session return');
    expect(within(partial).getByRole('img', { name: 'Quality: partial' })).toBeInTheDocument();
    expect(within(partial).getByText('partial')).toBeInTheDocument();
    expect(within(partial).getByText('Unavailable')).toBeInTheDocument();
    const fresh = cellOf('1-session return');
    expect(within(fresh).getByRole('img', { name: /^Quality: / })).toBeInTheDocument();
    expect(within(fresh).queryByText('fresh')).not.toBeInTheDocument();
  });

  it('shows a reason’s metric that the run lacks as Not configured', () => {
    const run: ResearchRun = {
      ...msReviewRunV3,
      metrics: msReviewRunV3.metrics.filter((m) => m.key !== 'price_crosscheck_max_deviation'),
      reasons: [
        ...msReviewRunV3.reasons,
        { ...msReviewRunV3.reasons[0], code: 'PRICE_CROSSCHECK', metric_keys: ['price_crosscheck_max_deviation'] },
      ],
    };
    render(<MetricsSheet run={run} previous={null} selectedReason={null} />);
    const cell = cellOf('price_crosscheck_max_deviation');
    expect(within(cell).getByText('Not configured')).toBeInTheDocument();
  });

  it('selects a flagged cell’s reason, and marks the selected reason’s cells', async () => {
    const onSelectReason = vi.fn();
    const { rerender } = render(
      <MetricsSheet run={msReviewRunV3} previous={null} selectedReason={null} onSelectReason={onSelectReason} />,
    );
    const button = screen.getByRole('button', { name: /20-session annualized volatility/ });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(button);
    expect(onSelectReason).toHaveBeenCalledWith('ELEVATED_VOLATILITY');

    rerender(
      <MetricsSheet
        run={msReviewRunV3}
        previous={null}
        selectedReason="ELEVATED_VOLATILITY"
        onSelectReason={onSelectReason}
      />,
    );
    expect(screen.getByRole('button', { name: /20-session annualized volatility/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('keeps the old-period caution on fundamentals, as an icon with its words for screen readers', () => {
    render(<MetricsSheet run={msReviewRunV3} previous={null} selectedReason={null} />);
    const cell = cellOf('Fiscal-year revenue growth');
    expect(within(cell).getByText('Old FY')).toHaveClass('sr-only');
    expect(within(cell).getByTitle(/more than 18 months before this run/)).toBeInTheDocument();
  });

  it('keeps the data notices', () => {
    render(<MetricsSheet run={msReviewRunV3} previous={null} selectedReason={null} />);
    expect(screen.getByText(/uses the FRED® API/)).toBeInTheDocument();
    expect(screen.getByText(/not portfolio risk/)).toBeInTheDocument();
  });
});
