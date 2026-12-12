import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ComponentProps } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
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
import { writeDisplayPreferences } from '../../../lib/displayPreferences';
import ResearchReport from './ResearchReport';

vi.mock('../../../api/researchRuns', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../api/researchRuns')>()),
  getPriceWindow: vi.fn(async () => priceWindowFixture),
}));

/** ResearchReport with its caller's session mode, as ResearchWorkspace holds it. */
function Harness({ mode: initial, ...props }: Omit<ComponentProps<typeof ResearchReport>, 'onModeChange'>) {
  const [mode, setMode] = useState(initial);
  return <ResearchReport {...props} mode={mode} onModeChange={setMode} />;
}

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
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <Harness
          run={run}
          mode={props.mode}
          history={props.history ?? []}
          historical={props.historical ?? false}
          exhausted={props.exhausted ?? false}
          onCheckAgain={props.onCheckAgain ?? vi.fn()}
        />
      </QueryClientProvider>
    </MemoryRouter>,
  );

const earlierMs: ResearchRun = {
  ...msReviewRunV3,
  run_id: 'earlier-ms',
  as_of: '2026-11-20T18:00:00+00:00',
  created_at: '2026-11-21T06:00:00+00:00',
};

describe('ResearchReport (mode D, stacked)', () => {
  it('keeps a filter and a chart mode chosen before the page re-renders', async () => {
    // Each writer once read the params of its last render, so the second click undid the first.
    renderReport(msReviewRunV3);
    const chart = await screen.findByRole('group', { name: 'Chart mode' });
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /^Cited/ }));
      fireEvent.click(within(chart).getByRole('button', { name: 'Price' }));
    });
    expect(screen.getByRole('button', { name: /^Cited/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(chart).getByRole('button', { name: 'Price' })).toHaveAttribute('aria-pressed', 'true');
  });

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
    // At least the panel's height, so a chart at its floor scrolls the panel rather than overflowing its padding.
    expect(within(chart).getByTestId('price-window-body')).toHaveClass('min-h-full');
    const why = screen.getByRole('region', { name: 'Why this result?' });
    expect(chart.parentElement).toBe(why.parentElement);
    expect(chart.compareDocumentPosition(why) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders the Quadrants for a B preference and the Snapshot sheet for C', () => {
    mockViewport(1440, 900);
    localStorage.setItem('vantage:display', JSON.stringify({ mode: 'B' }));
    const { unmount } = renderReport(msReviewRunV3);
    expect(h2s()).toEqual(['Price', 'Metrics', 'Sources']);
    unmount();
    localStorage.setItem('vantage:display', JSON.stringify({ mode: 'C' }));
    renderReport(msReviewRunV3);
    expect(h2s()).toEqual(['Metrics snapshot', 'Price']);
  });

  it('stacks the panels when the preference is D', () => {
    mockViewport(1440, 900);
    localStorage.setItem('vantage:display', JSON.stringify({ mode: 'D' }));
    renderReport(msReviewRunV3);
    expect(h2s()).toEqual(stackedHeadings);
  });

  it('follows a default mode saved in Settings while the report is open', () => {
    mockViewport(1440, 900);
    renderReport(msReviewRunV3);
    expectWorkstation();
    act(() => writeDisplayPreferences({ mode: 'D' }));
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

/** A metric key this build does not know: it falls in the `other` group and must still show. */
const withOtherMetric: ResearchRun = {
  ...msReviewRunV3,
  metrics: [
    ...msReviewRunV3.metrics,
    { ...msReviewRunV3.metrics[0], key: 'future_metric_x', label: 'A future metric', value: 3, unit: 'count' },
  ],
};

describe('ResearchReport mode B (Quadrants)', () => {
  afterEach(() => vi.unstubAllGlobals());

  const tablist = () => screen.getByRole('tablist', { name: 'Reasons and interpretation' });
  const sourcesQuadrant = () => screen.getByRole('region', { name: 'Sources' });

  it('splits the metrics into two narrow tables and gives Sources its own quadrant', () => {
    mockViewport(1440, 900);
    renderReport(msReviewRunV3, { mode: 'B', history: [msReviewRunV3, earlierMs] });
    expect(within(tablist()).getAllByRole('tab')).toEqual([
      within(tablist()).getByRole('tab', { name: 'Why this result?' }),
      within(tablist()).getByRole('tab', { name: 'AI' }),
    ]);

    const tables = within(screen.getByRole('region', { name: 'Metrics' })).getAllByRole('table');
    expect(tables).toHaveLength(2);
    const groups = (t: HTMLElement) => [...t.querySelectorAll('th[scope="colgroup"]')].map((c) => c.textContent);
    expect(groups(tables[0])).toEqual(['Price', 'Relative']);
    expect(groups(tables[1])).toEqual(['Fundamentals', 'Macro', 'Evidence and checks']);
    // Narrow: Win and Δ prev live in the row title, even at 1440 px.
    for (const t of tables) {
      expect([...t.querySelectorAll('thead th')].map((c) => c.textContent)).toEqual(['Metric', 'Value', 'Q']);
    }
    const rows = tables.flatMap((t) => [...t.querySelectorAll('tbody tr[title]')]);
    expect(rows).toHaveLength(msReviewRunV3.metrics.length);

    expect(within(sourcesQuadrant()).getAllByRole('listitem').length).toBeGreaterThan(0);
  });

  it('puts a metric of an unknown key in the right-hand table, under Other', () => {
    mockViewport(1440, 900);
    renderReport(withOtherMetric, { mode: 'B' });
    const [left, right] = within(screen.getByRole('region', { name: 'Metrics' })).getAllByRole('table');
    expect(within(left).queryByText('A future metric')).toBeNull();
    expect(within(right).getByText('A future metric')).toBeInTheDocument();
    expect(within(right).getByRole('columnheader', { name: 'Other' })).toBeInTheDocument();
  });

  it('marks selected evidence in the Sources quadrant and keeps the AI tab open', async () => {
    mockViewport(1440, 900);
    renderReport(msReviewRunV3, { mode: 'B' });
    expect(within(tablist()).getByRole('tab', { name: 'Why this result?' })).toHaveAttribute('aria-selected', 'true');

    await userEvent.click(within(tablist()).getByRole('tab', { name: 'AI' }));
    const cited = msReviewRunV3.interpretation!.evidence_ids[0];
    await userEvent.click(within(screen.getByRole('tabpanel')).getAllByRole('button')[0]);

    expect(within(tablist()).getByRole('tab', { name: 'AI' })).toHaveAttribute('aria-selected', 'true');
    const item = sourcesQuadrant().querySelector(`[data-evidence-id="${cited}"]`);
    expect(item).toHaveAttribute('aria-current', 'true');
    expect(item).toHaveClass('bg-surface-container-highest');
  });

  it('marks a chart marker’s source in the quadrant, and a reason filters it, without a Sources tab', async () => {
    mockViewport(1440, 900);
    renderReport(msReviewRunV3, { mode: 'B' });
    const chart = screen.getByRole('region', { name: /^Price/ });
    await userEvent.click(await within(chart).findByRole('button', { name: '1 SEC filing on Nov 20' }));
    const filing = msReviewRunV3.sources.find(
      (s) => s.source_type === 'filing' && s.event_time?.startsWith('2026-11-20'),
    )!;
    expect(sourcesQuadrant().querySelector(`[data-evidence-id="${filing.evidence_id}"]`)).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(within(tablist()).getByRole('tab', { name: 'Why this result?' })).toHaveAttribute('aria-selected', 'true');

    await userEvent.click(within(screen.getByRole('tabpanel')).getByRole('button', { name: /linked sources/ }));
    expect(within(sourcesQuadrant()).getByText(/Showing evidence for NEGATIVE_NEWS_SENTIMENT/)).toBeInTheDocument();
    expect(within(tablist()).getByRole('tab', { name: 'Why this result?' })).toHaveAttribute('aria-selected', 'true');
  });

  it('marks a selected reason’s rows in the split tables', async () => {
    mockViewport(1440, 900);
    renderReport(msReviewRunV3, { mode: 'B' });
    const row = within(screen.getByRole('region', { name: 'Metrics' })).getByRole('button', {
      name: /20-session annualized volatility/,
    });
    await userEvent.click(within(screen.getByRole('tabpanel')).getByRole('button', { name: /ELEVATED_VOLATILITY/ }));
    expect(row).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('ResearchReport mode C (Snapshot sheet)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('puts the metrics sheet above the chart and a Why, AI and Sources tab set', () => {
    mockViewport(1440, 900);
    renderReport(msReviewRunV3, { mode: 'C' });
    const sheet = screen.getByRole('region', { name: 'Metrics snapshot' });
    const chart = screen.getByRole('region', { name: /^Price/ });
    expect(sheet.compareDocumentPosition(chart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const tabs = within(screen.getByRole('tablist', { name: 'Reasons, interpretation and sources' }));
    expect(tabs.getAllByRole('tab')).toEqual([
      tabs.getByRole('tab', { name: 'Why' }),
      tabs.getByRole('tab', { name: 'AI' }),
      tabs.getByRole('tab', { name: `Sources ${msReviewRunV3.sources.length}` }),
    ]);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows a metric of an unknown key in the sheet, once', () => {
    mockViewport(1440, 900);
    renderReport(withOtherMetric, { mode: 'C' });
    const sheet = screen.getByRole('region', { name: 'Metrics snapshot' });
    expect(within(sheet).getAllByText('A future metric')).toHaveLength(1);
    expect(sheet.querySelector('[data-metric-key="future_metric_x"]')).not.toBeNull();
  });

  it('marks a selected reason’s cells in the sheet', async () => {
    mockViewport(1440, 900);
    renderReport(msReviewRunV3, { mode: 'C' });
    const cell = within(screen.getByRole('region', { name: 'Metrics snapshot' })).getByRole('button', {
      name: /20-session annualized volatility/,
    });
    expect(cell).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(within(screen.getByRole('tabpanel')).getByRole('button', { name: /ELEVATED_VOLATILITY/ }));
    expect(cell).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('ResearchReport mode buttons', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  const group = () => screen.getByRole('group', { name: 'Report mode' });
  const pressed = () =>
    within(group())
      .getAllByRole('button')
      .filter((b) => b.getAttribute('aria-pressed') === 'true')
      .map((b) => b.getAttribute('aria-label'));

  it('switches the mode for the session by mouse and keyboard, never saving it', async () => {
    mockViewport(1440, 900);
    localStorage.setItem('vantage:display', JSON.stringify({ direction: 'greenred', mode: 'A' }));
    renderReport(msReviewRunV3);
    expect(within(group()).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Workstation',
      'Quadrants',
      'Snapshot sheet',
      'Stacked',
    ]);
    expect(pressed()).toEqual(['Workstation']);

    await userEvent.click(within(group()).getByRole('button', { name: 'Quadrants' }));
    expect(pressed()).toEqual(['Quadrants']);
    expect(screen.getByRole('tablist', { name: 'Reasons and interpretation' })).toBeInTheDocument();

    within(group()).getByRole('button', { name: 'Snapshot sheet' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(pressed()).toEqual(['Snapshot sheet']);
    expect(screen.getByRole('region', { name: 'Metrics snapshot' })).toBeInTheDocument();

    await userEvent.keyboard('{Tab} ');
    expect(pressed()).toEqual(['Stacked']);
    expect(screen.getByRole('region', { name: 'AI interpretation' })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('vantage:display')!)).toEqual({ direction: 'greenred', mode: 'A' });
  });

  it('keeps the reason, evidence, filter and tab across every mode', async () => {
    mockViewport(1440, 900);
    renderReport(msReviewRunV3);
    const cited = msReviewRunV3.interpretation!.evidence_ids[0];
    const to = (name: string) => userEvent.click(within(group()).getByRole('button', { name }));
    const flagged = () =>
      screen.getByRole('button', { name: /20-session annualized volatility/ });
    const expectKept = (tab: string) => {
      expect(flagged()).toHaveAttribute('aria-pressed', 'true');
      expect(document.querySelector(`[data-evidence-id="${cited}"]`)).toHaveAttribute('aria-current', 'true');
      expect(screen.getByRole('button', { name: /^Cited / })).toHaveAttribute('aria-pressed', 'true');
      if (tab) expect(screen.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
    };

    await userEvent.click(
      within(screen.getByRole('region', { name: 'Why this result?' })).getByRole('button', {
        name: /ELEVATED_VOLATILITY/,
      }),
    );
    await userEvent.click(within(screen.getByRole('tabpanel')).getAllByRole('button')[0]);
    await userEvent.click(screen.getByRole('button', { name: /^Cited / }));
    const sources = `Sources ${msReviewRunV3.sources.length}`;
    expectKept(sources);

    await to('Quadrants');
    // B has no Sources tab: it shows its first tab, and its Sources quadrant keeps the state.
    expectKept('Why this result?');
    await to('Snapshot sheet');
    expectKept(sources);
    await to('Stacked');
    expectKept('');
    await to('Workstation');
    expectKept(sources);
  });

  it('disables the buttons below 1280 × 700, with Stacked pressed and the reason shown', () => {
    mockViewport(1024, 768);
    renderReport(msReviewRunV3, { mode: 'B' });
    expect(pressed()).toEqual(['Stacked']);
    for (const b of within(group()).getAllByRole('button')) expect(b).toBeDisabled();
    expect(group()).toHaveAccessibleDescription('Stacked below 1280 × 700');
    expect(screen.getByText('Stacked below 1280 × 700')).toBeVisible();
  });
});

describe('ResearchReport state matrix', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const states: [string, ResearchRun][] = [
    ['informational MSFT', msftInformationalRunV3],
    ['review MS', msReviewRunV3],
    ['insufficient data', msInsufficient],
    ['abstained', msAbstained],
    ['running', msRunning],
    ['failed', msFailed],
  ];
  const cases = states.flatMap(([name, run]) => (['A', 'B', 'C', 'D'] as const).map((mode) => [name, mode, run] as const));

  it.each(cases)('renders %s in mode %s with no console errors or warnings', async (_name, mode, run) => {
    const error = vi.spyOn(console, 'error');
    const warn = vi.spyOn(console, 'warn');
    mockViewport(1440, 900);
    const { container } = renderReport(run, { mode, history: [earlierMs] });
    if (run.workflow_status === 'succeeded') {
      await within(screen.getByRole('region', { name: /^Price/ })).findByRole('group', { name: 'Chart mode' });
    }
    expect(within(screen.getByRole('group', { name: 'Report mode' })).getByRole('button', { pressed: true })).toHaveAccessibleName(
      { A: 'Workstation', B: 'Quadrants', C: 'Snapshot sheet', D: 'Stacked' }[mode],
    );
    expectResearchOnlyCopy(container, run);
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});
