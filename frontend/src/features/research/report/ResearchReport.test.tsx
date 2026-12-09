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
import ResearchReport from './ResearchReport';

const renderReport = (
  run: ResearchRun,
  props: { history?: ResearchRun[]; historical?: boolean; exhausted?: boolean; onCheckAgain?: () => void } = {},
) =>
  render(
    <ResearchReport
      run={run}
      history={props.history ?? []}
      historical={props.historical ?? false}
      exhausted={props.exhausted ?? false}
      onCheckAgain={props.onCheckAgain ?? vi.fn()}
    />,
  );

const earlierMs: ResearchRun = {
  ...msReviewRunV3,
  run_id: 'earlier-ms',
  as_of: '2026-11-20T18:00:00+00:00',
  created_at: '2026-11-21T06:00:00+00:00',
};

describe('ResearchReport (mode D, stacked)', () => {
  it('stacks the panels in the mockup order under the header strip', () => {
    renderReport(msReviewRunV3);
    expect(screen.getByRole('heading', { level: 1, name: 'MS' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Why this result?',
      'Metrics',
      'AI interpretation',
      'Sources',
    ]);
  });

  it('heads the metrics with their version and the earlier run they compare against', () => {
    const { unmount } = renderReport(msReviewRunV3);
    const metrics = screen.getByRole('region', { name: 'Metrics' });
    expect(within(metrics).getByText(/eod-metrics-v3 · no earlier run/)).toBeInTheDocument();
    unmount();

    renderReport(msReviewRunV3, { history: [msReviewRunV3, earlierMs] });
    expect(
      within(screen.getByRole('region', { name: 'Metrics' })).getByText(/eod-metrics-v3 · Δ vs Nov 20, 2026/),
    ).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Metrics' })).getByText('Δ prev')).toBeInTheDocument();
  });

  it('opens the Receipt drawer with provenance and run details', async () => {
    renderReport(msReviewRunV3);
    expect(screen.queryByText('Snapshot provenance')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Receipt/ }));
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByText('Snapshot provenance')).toBeInTheDocument();
    expect(within(drawer).getByText('Run details')).toBeInTheDocument();
  });

  it('keeps the historical-run marker', () => {
    renderReport(msReviewRunV3, { historical: true });
    expect(screen.getByText('Historical run result')).toBeInTheDocument();
    expect(screen.getByText(/Original as of/)).toBeInTheDocument();
  });

  it('shows the running panel under the header strip and no panels while a run is running', async () => {
    const onCheckAgain = vi.fn();
    renderReport(msRunning, { exhausted: true, onCheckAgain });
    expect(screen.getByRole('heading', { level: 1, name: 'MS' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Running research analysis for MS');
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(onCheckAgain).toHaveBeenCalledOnce();
  });

  it('shows the failure box in the header strip and no panels for a failed run', () => {
    renderReport(msFailed);
    expect(screen.getByText('Research run execution failed')).toBeInTheDocument();
    expect(screen.getByText('Market prices could not be retrieved.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it.each([
    ['review', msReviewRunV3],
    ['informational', msftInformationalRunV3],
    ['insufficient data', msInsufficient],
    ['abstained', msAbstained],
    ['running', msRunning],
    ['failed', msFailed],
  ])('renders the %s state with research-only copy', (_name, run) => {
    const { container } = renderReport(run, { history: [earlierMs] });
    expectResearchOnlyCopy(container, run);
  });

  it('marks a selected reason’s metric rows', async () => {
    renderReport(msReviewRunV3);
    const metrics = screen.getByRole('region', { name: 'Metrics' });
    const row = within(metrics).getByRole('button', { name: /20-session annualized volatility/ });
    expect(row).toHaveAttribute('aria-pressed', 'false');

    const why = screen.getByRole('region', { name: 'Why this result?' });
    await userEvent.click(within(why).getByRole('button', { name: /ELEVATED_VOLATILITY/ }));
    expect(row).toHaveAttribute('aria-pressed', 'true');
  });

  it('marks cited evidence in the Sources panel when it is selected', async () => {
    renderReport(msReviewRunV3);
    const cited = msReviewRunV3.interpretation!.evidence_ids[0];
    const ai = screen.getByRole('region', { name: 'AI interpretation' });
    await userEvent.click(within(ai).getAllByRole('button')[0]);

    const sources = screen.getByRole('region', { name: 'Sources' });
    const item = sources.querySelector(`[data-evidence-id="${cited}"]`);
    expect(item).toHaveAttribute('aria-current', 'true');
  });

  it('filters the Sources panel to a reason’s linked sources', async () => {
    renderReport(msReviewRunV3);
    const why = screen.getByRole('region', { name: 'Why this result?' });
    await userEvent.click(within(why).getByRole('button', { name: /linked sources/ }));
    expect(
      within(screen.getByRole('region', { name: 'Sources' })).getByText(/Showing evidence for NEGATIVE_NEWS_SENTIMENT/),
    ).toBeInTheDocument();
  });

  it('dates the Δ comparison by the earlier run’s as-of date, not its creation time', () => {
    renderReport(msReviewRunV3, { history: [earlierMs] });
    const aux = within(screen.getByRole('region', { name: 'Metrics' })).getByText(/Δ vs/);
    expect(aux).toHaveTextContent('Δ vs Nov 20, 2026');
    expect(aux).not.toHaveTextContent('Nov 21');
  });

  it('falls back to the creation date when the earlier run has no as-of date', () => {
    renderReport(msReviewRunV3, { history: [{ ...earlierMs, as_of: null, created_at: '2026-11-21T06:00:00+00:00' }] });
    // No as_of means it cannot be ordered by market date; created_at (Nov 21) is still earlier than the run.
    expect(within(screen.getByRole('region', { name: 'Metrics' })).getByText(/Δ vs Nov 21, 2026/)).toBeInTheDocument();
  });

  it('scrolls the Sources panel into view when a reason’s linked sources are opened', async () => {
    const scroll = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scroll;
    try {
      renderReport(msReviewRunV3);
      const why = screen.getByRole('region', { name: 'Why this result?' });
      await userEvent.click(within(why).getByRole('button', { name: /linked sources?$/ }));
      const sources = screen.getByRole('region', { name: 'Sources' });
      expect(scroll).toHaveBeenCalledWith({ block: 'start' });
      expect(scroll.mock.contexts.at(-1)).toContain(sources);
    } finally {
      // @ts-expect-error jsdom has no scrollIntoView; restore that
      delete window.HTMLElement.prototype.scrollIntoView;
    }
  });

  it('uses the singular for one source', () => {
    renderReport({ ...msReviewRunV3, sources: msReviewRunV3.sources.slice(0, 1) });
    expect(within(screen.getByRole('region', { name: 'Sources' })).getByText('1 item')).toBeInTheDocument();
  });
});
