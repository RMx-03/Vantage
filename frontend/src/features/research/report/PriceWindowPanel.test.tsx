import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, useLocation, useNavigationType } from 'react-router-dom';
import { ApiError, getPriceWindow } from '../../../api/researchRuns';
import { msReviewRunV3, msftInformationalRunV3 } from '../../../test/fixtures';
import { msftPriceWindowFixture, priceWindowFixture } from '../../../test/priceBars';
import type { PriceWindow, ResearchRun } from '../../../types/research';
import { evidenceFacts } from './evidence';
import PriceWindowPanel from './PriceWindowPanel';

vi.mock('../../../api/researchRuns', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../api/researchRuns')>()),
  getPriceWindow: vi.fn(),
}));
const fetchWindow = vi.mocked(getPriceWindow);

const location = { search: '', navType: '' };
function LocationProbe() {
  const { search } = useLocation();
  const navType = useNavigationType();
  useEffect(() => {
    location.search = search;
    location.navType = navType;
  });
  return null;
}

const renderPanel = (run: ResearchRun = msReviewRunV3, onSelectEvidence = vi.fn(), url = '/app/research/r1') => {
  const client = new QueryClient();
  return render(
    <MemoryRouter initialEntries={['/app/research', url]} initialIndex={1}>
      <QueryClientProvider client={client}>
        <PriceWindowPanel run={run} selectedEvidence={null} onSelectEvidence={onSelectEvidence} />
      </QueryClientProvider>
      <LocationProbe />
    </MemoryRouter>,
  );
};

const loaded = async () => {
  await screen.findByRole('group', { name: 'Chart mode' });
  return screen.getByRole('region', { name: /Price/ });
};

/** The visually hidden data table's cells for one column, by header text. */
const column = (region: HTMLElement, header: string) => {
  const table = within(region).getByRole('table');
  const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent);
  const i = headers.indexOf(header);
  expect(i).toBeGreaterThanOrEqual(0);
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((r) => r.querySelectorAll('td')[i].textContent);
};

beforeEach(() => {
  fetchWindow.mockReset();
  fetchWindow.mockResolvedValue(priceWindowFixture);
});

describe('PriceWindowPanel', () => {
  it('opens in the chart mode the url names', async () => {
    renderPanel(msReviewRunV3, vi.fn(), '/app/research/r1?chart=price');
    const region = await loaded();
    expect(within(region).getByRole('button', { name: 'Price' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('falls back to Relative for an unknown chart mode', async () => {
    renderPanel(msReviewRunV3, vi.fn(), '/app/research/r1?chart=candles');
    const region = await loaded();
    expect(within(region).getByRole('button', { name: 'Relative' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('writes the chart mode to the url without adding a Back step, omitting the default', async () => {
    renderPanel(msReviewRunV3, vi.fn(), '/app/research/r1?tab=sources');
    const region = await loaded();
    await userEvent.click(within(region).getByRole('button', { name: 'Price' }));
    expect(location.search).toBe('?tab=sources&chart=price');
    expect(location.navType).toBe('REPLACE');
    await userEvent.click(within(region).getByRole('button', { name: 'Relative' }));
    expect(location.search).toBe('?tab=sources');
  });

  it('rebases every series to 0% at the first session in Relative mode', async () => {
    renderPanel();
    const region = await loaded();
    expect(within(region).getByRole('button', { name: 'Relative' })).toHaveAttribute('aria-pressed', 'true');
    for (const header of ['MS vs first session', 'SPY vs first session', 'XLF vs first session']) {
      const cells = column(region, header);
      expect(cells).toHaveLength(21);
      expect(cells[0]).toBe('0.00%');
    }
    // 170.88 / 188.85 − 1
    expect(column(region, 'MS vs first session')[20]).toBe('−9.52%');
    expect(fetchWindow).toHaveBeenCalledWith(msReviewRunV3.run_id);
  });

  it('draws the max-drawdown segment in Price mode, matching the run’s max_drawdown_20', async () => {
    renderPanel();
    const region = await loaded();
    expect(region.querySelector('[data-series="max-drawdown"]')).toBeNull();
    await userEvent.click(within(region).getByRole('button', { name: 'Price' }));
    expect(within(region).getByRole('button', { name: 'Price' })).toHaveAttribute('aria-pressed', 'true');

    const segment = region.querySelector('[data-series="max-drawdown"]');
    expect(segment).not.toBeNull();
    const drawn = Number(segment!.getAttribute('data-value'));
    const metric = msReviewRunV3.metrics.find((m) => m.key === 'max_drawdown_20')!.value!;
    expect(Math.abs(drawn * 100 - metric * 100)).toBeLessThan(0.01);
    // Peak Nov 4, trough Nov 20, labelled in words as well as drawn.
    expect(segment!.getAttribute('data-from')).toBe('2026-11-04');
    expect(segment!.getAttribute('data-to')).toBe('2026-11-20');
    expect(within(region).getAllByText(/Max drawdown −14\.59%/).length).toBeGreaterThan(0);
  });

  it('matches the MSFT run’s max_drawdown_20 from its own stored window', async () => {
    fetchWindow.mockResolvedValue(msftPriceWindowFixture);
    renderPanel(msftInformationalRunV3);
    const region = await loaded();
    await userEvent.click(within(region).getByRole('button', { name: 'Price' }));
    const drawn = Number(region.querySelector('[data-series="max-drawdown"]')!.getAttribute('data-value'));
    const metric = msftInformationalRunV3.metrics.find((m) => m.key === 'max_drawdown_20')!.value!;
    expect(Math.abs(drawn * 100 - metric * 100)).toBeLessThan(0.01);
    expect(fetchWindow).toHaveBeenCalledWith(msftInformationalRunV3.run_id);
  });

  it('draws no drawdown when the run could not compute max_drawdown_20', async () => {
    const tail = (a: readonly (number | null)[]) => a.slice(-14);
    fetchWindow.mockResolvedValue({
      ...priceWindowFixture,
      sessions: priceWindowFixture.sessions.slice(-14),
      market: { symbol: 'SPY', closes: tail(priceWindowFixture.market!.closes) },
      sector: { symbol: 'XLF', closes: tail(priceWindowFixture.sector!.closes) },
    });
    renderPanel({
      ...msReviewRunV3,
      metrics: msReviewRunV3.metrics.map((m) => (m.key === 'max_drawdown_20' ? { ...m, value: null } : m)),
    });
    const region = await loaded();
    await userEvent.click(within(region).getByRole('button', { name: 'Price' }));
    expect(region.querySelector('[data-series="max-drawdown"]')).toBeNull();
    expect(within(region).queryByText(/Max drawdown/)).toBeNull();
  });

  it('measures the drawdown over the last 21 sessions, as the run did', async () => {
    // A deeper fall in sessions before the metric's window must not be drawn.
    const early = { ...priceWindowFixture.sessions[0], date: '2026-10-27', close: 400 };
    const earlier = { ...early, date: '2026-10-24', close: 1000 };
    fetchWindow.mockResolvedValue({
      ...priceWindowFixture,
      sessions: [earlier, early, ...priceWindowFixture.sessions],
      market: { symbol: 'SPY', closes: [null, null, ...priceWindowFixture.market!.closes] },
      sector: { symbol: 'XLF', closes: [null, null, ...priceWindowFixture.sector!.closes] },
    });
    renderPanel();
    const region = await loaded();
    await userEvent.click(within(region).getByRole('button', { name: 'Price' }));
    const segment = region.querySelector('[data-series="max-drawdown"]')!;
    const metric = msReviewRunV3.metrics.find((m) => m.key === 'max_drawdown_20')!.value!;
    expect(Math.abs(Number(segment.getAttribute('data-value')) * 100 - metric * 100)).toBeLessThan(0.01);
    expect(segment.getAttribute('data-from')).toBe('2026-11-04');
  });

  it('leaves a gap where a context close is missing, never a bridge', async () => {
    const closes = [...priceWindowFixture.market!.closes];
    closes[10] = null;
    fetchWindow.mockResolvedValue({ ...priceWindowFixture, market: { symbol: 'SPY', closes } });
    renderPanel();
    const region = await loaded();
    const spy = region.querySelector('path[data-series="SPY"]')!.getAttribute('d')!;
    expect(spy.match(/M/g)).toHaveLength(2);
    expect(region.querySelector('path[data-series="MS"]')!.getAttribute('d')!.match(/M/g)).toHaveLength(1);
    expect(column(region, 'SPY vs first session')[10]).toBe('Unavailable');
  });

  it('says a series is unavailable when its first close is missing, never measures it from a later day', async () => {
    const closes = [...priceWindowFixture.market!.closes];
    closes[0] = null;
    fetchWindow.mockResolvedValue({ ...priceWindowFixture, market: { symbol: 'SPY', closes } });
    renderPanel();
    const region = await loaded();

    expect(new Set(column(region, 'SPY vs first session'))).toEqual(new Set(['Unavailable']));
    expect(within(region).getByTestId('price-legend')).toHaveTextContent('SPY Unavailable');
    expect(region.querySelector('path[data-series="SPY"]')).toBeNull();
  });

  it('does not compare SPY with itself', async () => {
    fetchWindow.mockResolvedValue({ ...priceWindowFixture, symbol: 'SPY', market: null, market_status: 'unavailable' });
    renderPanel();
    const region = await loaded();

    expect(within(within(region).getByTestId('price-legend')).getAllByText(/SPY/)).toHaveLength(1);
    expect(within(region).getByTestId('price-readout')).not.toHaveTextContent('Unavailable');
    expect(within(region).getAllByRole('columnheader', { name: 'SPY vs first session' })).toHaveLength(1);
  });

  it('writes a small volume in full, never as 0.00M', async () => {
    const sessions = priceWindowFixture.sessions.map((s) => ({ ...s, volume: 4_120 }));
    fetchWindow.mockResolvedValue({ ...priceWindowFixture, sessions });
    renderPanel();
    const region = await loaded();

    expect(within(region).getByTestId('price-readout')).toHaveTextContent('Vol 4,120');
  });

  it('groups evidence markers by session and type, with the count', async () => {
    renderPanel();
    const region = await loaded();
    // Five items on Nov 27 plus five on Thanksgiving (Nov 26), which maps to the next session.
    const news = within(region).getByRole('button', { name: '10 News items on Nov 27' });
    expect(news).toHaveTextContent('10');
    expect(within(region).queryByRole('button', { name: /on Nov 26/ })).toBeNull();
    expect(within(region).getByRole('button', { name: '1 SEC filing on Nov 20' })).toBeInTheDocument();
    expect(within(region).getByRole('button', { name: '1 Insider filing on Nov 20' })).toBeInTheDocument();
    // Items before the window (Sep 17 and Sep 24) get no marker.
    expect(within(region).getAllByRole('button', { name: /Insider filing/ })).toHaveLength(3);
  });

  it('selects a marker’s first item with its facts on click and on Enter', async () => {
    const onSelectEvidence = vi.fn();
    renderPanel(msReviewRunV3, onSelectEvidence);
    const region = await loaded();
    const marker = within(region).getByRole('button', { name: '1 SEC filing on Nov 20' });
    await userEvent.click(marker);
    const first = msReviewRunV3.sources.find(
      (s) => s.source_type === 'filing' && s.event_time?.startsWith('2026-11-20'),
    )!;
    expect(onSelectEvidence).toHaveBeenCalledWith(first.evidence_id, evidenceFacts(msReviewRunV3, first));

    const news = within(region).getByRole('button', { name: '10 News items on Nov 27' });
    news.focus();
    await userEvent.keyboard('{Enter}');
    const firstNews = msReviewRunV3.sources.find((s) => s.source_type === 'news')!;
    expect(onSelectEvidence).toHaveBeenLastCalledWith(
      firstNews.evidence_id,
      evidenceFacts(msReviewRunV3, firstNews),
    );
  });

  it('spans the news-coverage band from news_coverage_start to news_coverage_end', async () => {
    renderPanel();
    const region = await loaded();
    const band = region.querySelector('[data-band="news-coverage"]')!;
    expect(band.getAttribute('data-from')).toBe('2026-11-20');
    expect(band.getAttribute('data-to')).toBe('2026-11-27');
    expect(within(region).getByText('News coverage Nov 20 – Nov 27')).toBeInTheDocument();
  });

  it('shows no band when the run has no news coverage window', async () => {
    renderPanel({
      ...msReviewRunV3,
      snapshot: { ...msReviewRunV3.snapshot!, news_coverage_start: null, news_coverage_end: null },
    });
    const region = await loaded();
    expect(region.querySelector('[data-band="news-coverage"]')).toBeNull();
  });

  it('shows the insufficient text when fewer than 21 sessions were saved', async () => {
    const tail = (a: readonly (number | null)[]) => a.slice(-14);
    fetchWindow.mockResolvedValue({
      ...priceWindowFixture,
      sessions: priceWindowFixture.sessions.slice(-14),
      market: { symbol: 'SPY', closes: tail(priceWindowFixture.market!.closes) },
      sector: { symbol: 'XLF', closes: tail(priceWindowFixture.sector!.closes) },
    });
    renderPanel();
    const region = await loaded();
    expect(
      within(region).getByText('Fewer than 21 daily sessions are available for metric calculation.'),
    ).toBeInTheDocument();
    expect(within(region).getByRole('heading', { name: 'Price · 14 sessions' })).toBeInTheDocument();
  });

  it.each([
    ['PRICE_WINDOW_UNAVAILABLE', 404],
    ['RUN_NOT_FOUND', 404],
  ])('says nothing was saved on %s (%i)', async (code, status) => {
    fetchWindow.mockRejectedValue(new ApiError(status, { code, message: 'x' }));
    renderPanel();
    expect(await screen.findByText('No price data was saved for this run.')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Chart mode' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it.each([
    ['a server error', new ApiError(500, { code: 'INTERNAL_ERROR', message: 'x' })],
    ['an expired session', new ApiError(401, { code: 'AUTH_REQUIRED', message: 'x' })],
    ['no connection', new TypeError('Failed to fetch')],
  ])('does not claim nothing was saved on %s, and tries again when asked', async (_name, error) => {
    fetchWindow.mockRejectedValue(error);
    renderPanel();
    const again = await screen.findByRole('button', { name: 'Try again' }, { timeout: 4000 });
    expect(screen.getByText('The price data could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText('No price data was saved for this run.')).toBeNull();
    fetchWindow.mockResolvedValue(priceWindowFixture);
    await userEvent.click(again);
    expect(await screen.findByRole('group', { name: 'Chart mode' })).toBeInTheDocument();
  });

  it('does not retry a 404', async () => {
    fetchWindow.mockRejectedValue(new ApiError(404, { code: 'PRICE_WINDOW_UNAVAILABLE', message: 'x' }));
    renderPanel();
    await screen.findByText('No price data was saved for this run.');
    expect(fetchWindow).toHaveBeenCalledTimes(1);
  });

  it('makes no request for a run without a snapshot', () => {
    renderPanel({ ...msReviewRunV3, snapshot: null });
    expect(screen.getByText('No price data was saved for this run.')).toBeInTheDocument();
    expect(fetchWindow).not.toHaveBeenCalled();
  });

  it('reserves its height while loading, so the report does not shift', async () => {
    let resolve: (w: PriceWindow) => void = () => {};
    fetchWindow.mockReturnValue(new Promise((r) => (resolve = r)));
    renderPanel();
    const body = screen.getByTestId('price-window-body');
    const reserved = body.className;
    expect(reserved).toMatch(/\bh-\[\d+px\]/);
    expect(within(body).getByText('Loading price window…')).toBeInTheDocument();
    resolve(priceWindowFixture);
    await loaded();
    expect(screen.getByTestId('price-window-body').className).toBe(reserved);
  });

  it('reads each session from the keyboard', async () => {
    renderPanel();
    const region = await loaded();
    const readout = within(region).getByTestId('price-readout');
    expect(readout).toHaveTextContent('Nov 27');
    expect(readout).toHaveTextContent('$170.88');
    const chart = within(region).getByRole('group', { name: /MS price window/ });
    chart.focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(readout).toHaveTextContent('Nov 25');
    expect(readout).toHaveTextContent('$167.55');
    await userEvent.keyboard('{Home}');
    expect(readout).toHaveTextContent('Oct 29');
    expect(readout).toHaveTextContent('$188.85');
    await userEvent.keyboard('{End}');
    expect(readout).toHaveTextContent('Nov 27');
  });

  it('labels every series in words and marks partial volume', async () => {
    const sessions = priceWindowFixture.sessions.map((s, i) => (i === 3 ? { ...s, volume: 0 } : s));
    // The backend stores a missing volume as 0 and grades the series partial.
    fetchWindow.mockResolvedValue({ ...priceWindowFixture, sessions, volume_quality: 'partial' });
    renderPanel();
    const region = await loaded();
    const legend = within(region).getByTestId('price-legend');
    for (const label of ['MS', 'SPY', 'XLF']) expect(within(legend).getByText(label)).toBeInTheDocument();
    expect(within(legend).getByText('Volume partial')).toBeInTheDocument();

    // The API sends a missing volume as 0: the session reads "not reported", never a quiet 0.
    within(region).getByRole('group', { name: /MS price window/ }).focus();
    await userEvent.keyboard('{Home}{ArrowRight}{ArrowRight}{ArrowRight}');
    const readout = within(region).getByTestId('price-readout');
    expect(readout).toHaveTextContent('Nov 3');
    expect(readout).toHaveTextContent('Vol not reported');
    expect(readout).not.toHaveTextContent('0.00M');
    expect(column(region, 'Volume')[3]).toBe('Not reported');
    expect(column(region, 'Volume')[4]).toBe('7,871,508');
  });

  it('labels price ticks distinctly for a low-priced stock', async () => {
    const closes = Array.from({ length: 21 }, (_, i) => 3.1 + (0.8 * i) / 20);
    fetchWindow.mockResolvedValue({
      ...priceWindowFixture,
      sessions: priceWindowFixture.sessions.map((s, i) => ({ ...s, close: closes[i] })),
    });
    renderPanel();
    const region = await loaded();
    await userEvent.click(within(region).getByRole('button', { name: 'Price' }));
    const ticks = [...region.querySelectorAll('svg[role="group"] text')]
      .map((t) => t.textContent ?? '')
      .filter((t) => t.startsWith('$'));
    expect(ticks).toHaveLength(4);
    expect(new Set(ticks).size).toBe(4);
  });

  const allNull = { symbol: 'XLF', closes: priceWindowFixture.sessions.map(() => null) };
  it.each([
    ['unavailable with no series', { sector: null, sector_status: 'unavailable' }, 'XLF', 'Unavailable'],
    ['unavailable with all-null closes', { sector: allNull, sector_status: 'unavailable' }, 'XLF', 'Unavailable'],
    ['not requested', { sector: null, sector_status: 'not_requested', sector_symbol: null }, 'Sector', 'Not configured'],
  ] as const)('labels a sector that is %s by its status', async (_case, patch, name, word) => {
    fetchWindow.mockResolvedValue({ ...priceWindowFixture, ...patch });
    renderPanel();
    const region = await loaded();
    expect(within(within(region).getByTestId('price-legend')).getByText(`${name} ${word}`)).toBeInTheDocument();
    expect(within(region).getByTestId('price-readout')).toHaveTextContent(`${name} ${word}`);
    expect(new Set(column(region, `${name} vs first session`))).toEqual(new Set([word]));
    expect(region.querySelector(`path[data-series="${name}"]`)).toBeNull();
    await waitFor(() => expect(region.querySelector('path[data-series="MS"]')).not.toBeNull());
  });

  it('names the sector from sector_symbol and labels an unavailable market', async () => {
    fetchWindow.mockResolvedValue({ ...priceWindowFixture, market: null, market_status: 'unavailable' });
    renderPanel();
    const region = await loaded();
    const legend = within(region).getByTestId('price-legend');
    expect(within(legend).getByText('SPY Unavailable')).toBeInTheDocument();
    expect(within(legend).getByText('XLF')).toBeInTheDocument();
    expect(within(region).getByTestId('price-readout')).toHaveTextContent('SPY Unavailable');
    expect(new Set(column(region, 'SPY vs first session'))).toEqual(new Set(['Unavailable']));
    expect(region.querySelector('path[data-series="SPY"]')).toBeNull();
  });

  it('shows the stored price quality in words when it is not fresh', async () => {
    fetchWindow.mockResolvedValue({ ...priceWindowFixture, price_quality: 'stale' });
    renderPanel();
    const region = await loaded();
    expect(within(within(region).getByTestId('price-legend')).getByText('Prices stale')).toBeInTheDocument();
  });

  it('notes partial volume from volume_quality, even with no zero session', async () => {
    fetchWindow.mockResolvedValue({ ...priceWindowFixture, volume_quality: 'partial' });
    renderPanel();
    const region = await loaded();
    expect(within(within(region).getByTestId('price-legend')).getByText('Volume partial')).toBeInTheDocument();
  });

  it('shows no quality note when prices and volume are fresh, even with a zero-volume session', async () => {
    const sessions = priceWindowFixture.sessions.map((s, i) => (i === 3 ? { ...s, volume: 0 } : s));
    fetchWindow.mockResolvedValue({ ...priceWindowFixture, sessions });
    renderPanel();
    const legend = within(await loaded()).getByTestId('price-legend');
    expect(within(legend).queryByText(/^Volume /)).toBeNull();
    expect(within(legend).queryByText(/^Prices /)).toBeNull();
  });

  describe('on a short chart box', () => {
    /** A ResizeObserver that reports one box size, so the chart lays out as a browser would. */
    const boxOf = (height: number) =>
      vi.stubGlobal(
        'ResizeObserver',
        class {
          cb: ResizeObserverCallback;
          constructor(cb: ResizeObserverCallback) {
            this.cb = cb;
          }
          observe() {
            this.cb([{ contentRect: { width: 600, height } } as ResizeObserverEntry], this as never);
          }
          disconnect() {}
        },
      );
    const geometry = async () => {
      const region = await loaded();
      const svg = region.querySelector('svg[role="group"]')!;
      const grid = [...svg.querySelectorAll('g > line')].map((l) => Number(l.getAttribute('y1')));
      const marker = within(region).getByRole('button', { name: '10 News items on Nov 27' }).querySelector('rect')!;
      const lanes = ['news', 'filing', 'insider'].map((t) => Number(within(region).getByText(t).getAttribute('y')));
      const date = Number(within(region).getByText('Oct 29').getAttribute('y'));
      return { svg, priceSpan: Math.max(...grid) - Math.min(...grid), marker, lanes, date };
    };
    afterEach(() => vi.unstubAllGlobals());

    it('shrinks the lanes and volume below 180 px, keeping markers and counts readable', async () => {
      boxOf(100);
      renderPanel();
      const g = await geometry();
      expect(g.svg).toHaveAttribute('height', '100');
      expect(Number(g.marker.getAttribute('height'))).toBeGreaterThanOrEqual(9);
      expect(g.lanes[1] - g.lanes[0]).toBeGreaterThanOrEqual(11);
      // Was 14 px at 100 px tall: the price lines need room to read.
      expect(g.priceSpan).toBeGreaterThanOrEqual(22);
      expect(g.date).toBe(98);
    });

    it('keeps the full geometry from 180 px up', async () => {
      boxOf(220);
      renderPanel();
      const g = await geometry();
      expect(g.marker).toHaveAttribute('height', '11');
      expect(g.lanes).toEqual([144, 157, 170]);
      expect(g.date).toBe(218);
    });
  });
});
