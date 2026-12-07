import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  msAbstained,
  msFailed,
  msInsufficient,
  msReviewRunV3,
  msRunning,
  msftInformationalRunV3,
} from '../../../test/fixtures';
import { ApiError, getPriceWindow } from '../../../api/researchRuns';
import { mockViewport } from '../../../test/mockViewport';
import { priceWindowFixture } from '../../../test/priceBars';
import { expectResearchOnlyCopy } from '../../../test/researchOnlyCopy';
import type { ReportMode, ResearchRun } from '../../../types/research';
import ResearchReport from './ResearchReport';

vi.mock('../../../api/researchRuns', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../api/researchRuns')>()),
  getPriceWindow: vi.fn(async () => priceWindowFixture),
}));

const renderReport = (
  run: ResearchRun,
  props: {
    history?: ResearchRun[];
    historical?: boolean;
    exhausted?: boolean;
    onCheckAgain?: () => void;
    mode?: ReportMode;
  } = {},
) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ResearchReport
        run={run}
        mode={props.mode}
        history={props.history ?? []}
        historical={props.historical ?? false}
        exhausted={props.exhausted ?? false}
        onCheckAgain={props.onCheckAgain ?? vi.fn()}
      />
    </QueryClientProvider>,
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
      'Price',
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

  it('charts the price window above the reasons, and a marker selects its source', async () => {
    const { container } = renderReport(msReviewRunV3);
    const chart = screen.getByRole('region', { name: /^Price/ });
    await within(chart).findByRole('group', { name: 'Chart mode' });
    expect(within(chart).getByRole('heading', { name: 'Price · 21 sessions' })).toBeInTheDocument();
    expectResearchOnlyCopy(container, msReviewRunV3);

    await userEvent.click(within(chart).getByRole('button', { name: '1 SEC filing on Nov 20' }));
    const filing = msReviewRunV3.sources.find(
      (s) => s.source_type === 'filing' && s.event_time?.startsWith('2026-11-20'),
    )!;
    const sources = screen.getByRole('region', { name: 'Sources' });
    expect(sources.querySelector(`[data-evidence-id="${filing.evidence_id}"]`)).toHaveAttribute('aria-current', 'true');
    expect(within(chart).getByRole('button', { name: '1 SEC filing on Nov 20' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows the plain message in the chart panel on a 404 while every other panel renders', async () => {
    vi.mocked(getPriceWindow).mockRejectedValueOnce(
      new ApiError(404, { code: 'PRICE_WINDOW_UNAVAILABLE', message: 'No price window.' }),
    );
    renderReport(msReviewRunV3);
    const chart = screen.getByRole('region', { name: /^Price/ });
    expect(await within(chart).findByText('No price data was saved for this run.')).toBeInTheDocument();
    for (const name of ['Why this result?', 'Metrics', 'AI interpretation', 'Sources']) {
      expect(screen.getByRole('region', { name })).toBeInTheDocument();
    }
    expect(within(screen.getByRole('region', { name: 'Metrics' })).getByText('20-session return')).toBeInTheDocument();
  });

  it('uses the singular for one source', () => {
    renderReport({ ...msReviewRunV3, sources: msReviewRunV3.sources.slice(0, 1) });
    expect(within(screen.getByRole('region', { name: 'Sources' })).getByText('1 item')).toBeInTheDocument();
  });
});

describe('ResearchReport mode selection', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  const stackedHeadings = ['Price', 'Why this result?', 'Metrics', 'AI interpretation', 'Sources'];
  // The chart's title gains its session count once the window loads; compare the panel names.
  const h2s = () => screen.queryAllByRole('heading', { level: 2 }).map((h) => h.textContent?.replace(/ · .*/, ''));

  const expectWorkstation = () => {
    // Chart, reasons and metrics are panels; interpretation and sources share one tab set.
    expect(h2s()).toEqual(['Price', 'Why this result?', 'Metrics']);
    const tabs = within(screen.getByRole('tablist', { name: 'Interpretation and sources' }));
    expect(tabs.getAllByRole('tab')).toEqual([
      tabs.getByRole('tab', { name: 'AI' }),
      tabs.getByRole('tab', { name: `Sources ${msReviewRunV3.sources.length}` }),
    ]);
    expect(screen.getByRole('tabpanel')).toBeInTheDocument();
  };

  it('renders the Workstation when the viewport fits and the preference is A', () => {
    mockViewport(1440, 900);
    renderReport(msReviewRunV3);
    expectWorkstation();
  });

  it('moves focus to the chosen source when the Workstation switches to its tab', async () => {
    mockViewport(1440, 900);
    renderReport(msReviewRunV3);
    const cited = msReviewRunV3.interpretation!.evidence_ids[0];
    await userEvent.click(within(screen.getByRole('tabpanel')).getAllByRole('button')[0]);
    expect(screen.getByRole('tab', { name: /Sources/ })).toHaveAttribute('aria-selected', 'true');
    expect(document.querySelector(`[data-evidence-id="${cited}"]`)).toHaveFocus();
  });

  it('leaves focus on the citation when the stacked report keeps it on screen', async () => {
    mockViewport(1440, 900);
    renderReport(msReviewRunV3, { mode: 'D' });
    const citation = within(screen.getByRole('region', { name: 'AI interpretation' })).getAllByRole('button')[0];
    await userEvent.click(citation);
    expect(citation).toHaveFocus();
  });

  it('charts the price window above the reasons in the Workstation, sized to fit', async () => {
    mockViewport(1440, 900);
    renderReport(msReviewRunV3);
    const chart = screen.getByRole('region', { name: /^Price/ });
    await within(chart).findByRole('group', { name: 'Chart mode' });
    expect(within(chart).getByRole('heading', { name: 'Price · 21 sessions' })).toBeInTheDocument();
    expect(within(chart).getByTestId('price-window-body')).toHaveClass('h-full');
    const why = screen.getByRole('region', { name: 'Why this result?' });
    expect(chart.parentElement).toBe(why.parentElement);
    expect(chart.compareDocumentPosition(why) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders the Workstation for B and C preferences until those layouts exist', () => {
    mockViewport(1440, 900);
    localStorage.setItem('vantage:display', JSON.stringify({ mode: 'C' }));
    renderReport(msReviewRunV3);
    expectWorkstation();
  });

  it('stacks the panels when the preference is D', () => {
    mockViewport(1440, 900);
    localStorage.setItem('vantage:display', JSON.stringify({ mode: 'D' }));
    renderReport(msReviewRunV3);
    expect(h2s()).toEqual(stackedHeadings);
  });

  it('lets a prop override the saved preference without writing it', () => {
    mockViewport(1440, 900);
    renderReport(msReviewRunV3, { mode: 'D' });
    expect(h2s()).toEqual(stackedHeadings);
    expect(localStorage.getItem('vantage:display')).toBeNull();
  });

  it.each([
    [1024, 768],
    [1279, 900],
    [1440, 699],
  ])('stacks the panels at %i × %i whatever the preference', (w, h) => {
    mockViewport(w, h);
    renderReport(msReviewRunV3, { mode: 'A' });
    expect(h2s()).toEqual(stackedHeadings);
  });

  it('keeps the selected reason, evidence and tab when the mode changes', async () => {
    const vp = mockViewport(1440, 900);
    renderReport(msReviewRunV3);
    const cited = msReviewRunV3.interpretation!.evidence_ids[0];
    const volatility = () =>
      within(screen.getByRole('region', { name: 'Metrics' })).getByRole('button', {
        name: /20-session annualized volatility/,
      });

    await userEvent.click(
      within(screen.getByRole('region', { name: 'Why this result?' })).getByRole('button', {
        name: /ELEVATED_VOLATILITY/,
      }),
    );
    await userEvent.click(within(screen.getByRole('tabpanel')).getAllByRole('button')[0]);
    expect(screen.getByRole('tab', { name: /Sources/ })).toHaveAttribute('aria-selected', 'true');
    expect(document.querySelector(`[data-evidence-id="${cited}"]`)).toHaveAttribute('aria-current', 'true');
    expect(volatility()).toHaveAttribute('aria-pressed', 'true');

    act(() => vp.resize(1024, 768));
    expect(h2s()).toEqual(stackedHeadings);
    expect(volatility()).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(screen.getByRole('region', { name: 'Sources' }))
        .getAllByRole('listitem')
        .find((li) => li.getAttribute('data-evidence-id') === cited),
    ).toHaveAttribute('aria-current', 'true');

    act(() => vp.resize(1440, 900));
    expectWorkstation();
    expect(screen.getByRole('tab', { name: /Sources/ })).toHaveAttribute('aria-selected', 'true');
    expect(volatility()).toHaveAttribute('aria-pressed', 'true');
  });

  it('moves Win and Δ prev into the row title below 1400 px wide', () => {
    const vp = mockViewport(1280, 800);
    renderReport(msReviewRunV3, { history: [msReviewRunV3, earlierMs] });
    const metrics = () => screen.getByRole('region', { name: 'Metrics' });
    const headers = () => [...metrics().querySelectorAll('thead th')].map((c) => c.textContent);
    expect(headers()).toEqual(['Metric', 'Value', 'Q']);
    const row = within(metrics()).getByRole('button', { name: /20-session annualized volatility/ }).closest('tr')!;
    expect(row.title).toMatch(/window 20s · Δ prev /);

    act(() => vp.resize(1440, 900));
    expect(headers()).toEqual(['Metric', 'Value', 'Win', 'Q', 'Δ prev']);
  });

  it.each([
    ['review', msReviewRunV3],
    ['informational', msftInformationalRunV3],
    ['insufficient data', msInsufficient],
    ['abstained', msAbstained],
    ['running', msRunning],
    ['failed', msFailed],
  ])('renders the %s state in the Workstation with research-only copy', (_name, run) => {
    mockViewport(1440, 900);
    const { container } = renderReport(run, { history: [earlierMs] });
    expectResearchOnlyCopy(container, run);
  });
});
