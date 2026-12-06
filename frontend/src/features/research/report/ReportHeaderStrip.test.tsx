import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  informationalRun,
  msFailed,
  msInsufficient,
  msReviewRunV3,
  msRunning,
  msftInformationalRunV3,
} from '../../../test/fixtures';
import type { ResearchRun } from '../../../types/research';
import ReportHeaderStrip from './ReportHeaderStrip';

const HEADLINE_LABELS = [
  '1-session return',
  '5-session return',
  '20-session return',
  '20-session excess return vs SPY',
  '20-session excess return vs XLF',
  '20-session annualized volatility',
  '20-session maximum drawdown',
  '20-session average dollar volume',
];

const renderStrip = (run: ResearchRun, props: { historical?: boolean; onOpenReceipt?: () => void } = {}) =>
  render(<ReportHeaderStrip run={run} onOpenReceipt={props.onOpenReceipt ?? vi.fn()} historical={props.historical} />);

describe('ReportHeaderStrip', () => {
  it('shows the symbol, status chip and summary', () => {
    renderStrip(msReviewRunV3);
    expect(screen.getByRole('heading', { level: 1, name: 'MS' })).toBeInTheDocument();
    expect(screen.getByText('review')).toBeInTheDocument();
    expect(
      screen.getByText('Research run requires review: Elevated Volatility; Negative News Sentiment.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Nov 27, 2026')).toBeInTheDocument();
  });

  it('shows the 8 headline values with the API label as their title', () => {
    renderStrip(msReviewRunV3);
    for (const label of HEADLINE_LABELS) expect(screen.getByTitle(label)).toBeInTheDocument();
    expect(screen.getByTitle('1-session return')).toHaveTextContent('▲ +1.99%');
    expect(screen.getByTitle('20-session return')).toHaveTextContent('▼ −9.52%');
    expect(screen.getByTitle('20-session maximum drawdown')).toHaveTextContent('▼ −14.59%');
    // Volatility and dollar volume have no direction: plain values, no arrow.
    expect(screen.getByTitle('20-session annualized volatility')).toHaveTextContent(/^Vol 20D.*44\.35%$/);
    expect(screen.getByTitle('20-session average dollar volume')).toHaveTextContent('$1.21B');
    expect(screen.getByTitle('20-session average dollar volume')).not.toHaveTextContent('▲');
  });

  it('names the sector cell by the run’s sector symbol, keeping the full label as its title', () => {
    renderStrip(msReviewRunV3);
    expect(screen.getByTitle('20-session excess return vs XLF')).toHaveTextContent(/^vs XLF 20D/);
    expect(screen.queryByText('vs sector 20D')).not.toBeInTheDocument();
  });

  it('shows Unavailable for a missing value, never zero', () => {
    renderStrip(msInsufficient);
    expect(screen.getByTitle('20-session return')).toHaveTextContent('Unavailable');
    expect(screen.getByTitle('20-session annualized volatility')).toHaveTextContent('Unavailable');
  });

  it('shows Unavailable, not a cause, for a headline metric absent from the run', () => {
    renderStrip({
      ...msReviewRunV3,
      metrics: msReviewRunV3.metrics.filter((m) => m.key !== 'excess_return_20_vs_sector'),
    });
    const cell = screen.getByTitle('vs sector 20D');
    expect(cell).toHaveTextContent('Unavailable');
    expect(cell).not.toHaveTextContent('Not configured');
  });

  it('marks a cell whose metric a reason references, in words as well as an icon', () => {
    renderStrip(msReviewRunV3);
    expect(screen.getByTitle('20-session annualized volatility')).toHaveTextContent('Flagged by a reason');
    expect(screen.getByTitle('20-session return')).not.toHaveTextContent('Flagged by a reason');
  });

  it('shows one quality dot per data role, with the provider in its title', () => {
    renderStrip(msftInformationalRunV3);
    const group = screen.getByRole('group', { name: 'Data quality' });
    const dots = within(group).getAllByRole('img');
    // Overall plus prices, news, filings, fundamentals, macro, cross-check and model.
    expect(dots).toHaveLength(8);
    expect(within(group).getByTitle('Prices (alpaca): fresh')).toBeInTheDocument();
    expect(within(group).getByTitle('News (alpaca,finnhub): fresh')).toBeInTheDocument();
    expect(within(group).getByTitle('X-check (no provider): not configured')).toBeInTheDocument();
    expect(within(group).getByTitle('Model (gemini-3.5-flash): healthy')).toBeInTheDocument();
    expect(within(group).getByTitle('Overall: sufficient')).toBeInTheDocument();
  });

  it('leaves out roles an older run never recorded, and does not claim it had no provider', () => {
    renderStrip(informationalRun);
    const group = screen.getByRole('group', { name: 'Data quality' });
    // Overall plus prices, news and model: the run recorded nothing for the other roles.
    expect(within(group).getAllByRole('img')).toHaveLength(4);
    expect(within(group).queryByText('Filings')).not.toBeInTheDocument();
    expect(within(group).queryByText('not configured')).not.toBeInTheDocument();
    expect(within(group).getByTitle('Prices (provider not recorded): fresh')).toBeInTheDocument();
    expect(within(group).getByTitle('Model (gemini-2.5-flash): healthy')).toBeInTheDocument();
  });

  it('offers copy-link and Receipt buttons', async () => {
    const onOpenReceipt = vi.fn();
    renderStrip(msReviewRunV3, { onOpenReceipt });
    expect(screen.getByRole('button', { name: 'Copy link to this run' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Receipt' }));
    expect(onOpenReceipt).toHaveBeenCalledOnce();
  });

  it('marks a reopened run as historical with its original as-of date', () => {
    const { rerender } = renderStrip(msReviewRunV3, { historical: true });
    expect(screen.getByText('Historical run result')).toBeInTheDocument();
    expect(screen.getByText('Original as of: Nov 27, 2026')).toBeInTheDocument();
    rerender(<ReportHeaderStrip run={msReviewRunV3} onOpenReceipt={vi.fn()} />);
    expect(screen.queryByText('Historical run result')).not.toBeInTheDocument();
  });

  it('shows the failure box and no headline values for a failed run', () => {
    renderStrip(msFailed);
    expect(screen.getByText('Research run execution failed')).toBeInTheDocument();
    expect(screen.getByText('Market prices could not be retrieved.')).toBeInTheDocument();
    expect(screen.getByText('Code: MARKET_DATA_PROVIDER_FAILED')).toBeInTheDocument();
    expect(screen.queryByTitle('20-session return')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Data quality' })).not.toBeInTheDocument();
  });

  it('shows a running chip and no headline values while the run is in progress', () => {
    renderStrip(msRunning);
    expect(screen.getByText('running')).toBeInTheDocument();
    expect(screen.queryByTitle('20-session return')).not.toBeInTheDocument();
  });

  it('writes a non-healthy role state next to its dot, and nothing for a healthy one', () => {
    const run = {
      ...msReviewRunV3,
      data_quality: { ...msReviewRunV3.data_quality!, prices: 'fresh', news: 'stale', filings: 'not_configured' },
    } as ResearchRun;
    renderStrip(run);
    const group = screen.getByRole('group', { name: 'Data quality' });
    expect(within(group).getByText('stale')).toBeInTheDocument();
    expect(within(group).getByText('not configured')).toBeInTheDocument();
    expect(within(group).queryByText('fresh')).not.toBeInTheDocument();
    expect(within(group).queryByText('healthy')).not.toBeInTheDocument();
  });
});
