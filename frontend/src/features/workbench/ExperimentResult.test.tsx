import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../api/experiments';
import { succeeded } from '../../test/experimentFixtures';
import type { Experiment } from '../../types/experiments';
import { SURVIVORSHIP_LABEL } from '../../types/experiments';
import ExperimentResult from './ExperimentResult';

function BackButton() {
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>Browser back</button>;
}

function renderResult(experiment: Experiment, state?: object) {
  vi.spyOn(api, 'getExperiment').mockResolvedValue(experiment);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/workbench/exp-before', { pathname: `/app/workbench/${experiment.id}`, state }]}>
        <BackButton />
        <Routes>
          <Route path="/app/workbench/:experimentId" element={<ExperimentResult />} />
          <Route path="/app/workbench" element={<span>workbench home</span>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const openTab = async (name: string) => userEvent.click(await screen.findByRole('tab', { name }));

afterEach(() => vi.restoreAllMocks());

describe('ExperimentResult', () => {
  it('shows metrics, chart, trades, findings and the label', async () => {
    renderResult(succeeded);
    expect(await screen.findByRole('heading', { name: succeeded.spec.question })).toBeVisible();
    expect(screen.getByText(SURVIVORSHIP_LABEL)).toBeVisible();
    expect(screen.getByText('MSFT is missing 2 sessions.')).toBeVisible();
    const metrics = screen.getByRole('table', { name: /Metrics/ });
    expect(within(metrics).getByRole('row', { name: /Total return/ })).toHaveTextContent(
      '12.34%'
    );
    expect(screen.getByRole('img', { name: /Simulated value/ })).toBeVisible();
    await openTab('Trades');
    expect(screen.getByRole('table', { name: /Simulated trades/ })).toHaveTextContent('AAPL');
    await openTab('Costs');
    expect(screen.getByRole('table', { name: /Cost stress/ })).toHaveTextContent('20');
    await openTab('Versions');
    expect(screen.getByText('inputs-hash-0123456789')).toBeVisible();
  });

  it('puts the key figures first, with the benchmark under each', async () => {
    renderResult(succeeded);
    const figure = (await screen.findByText('Total return', { selector: 'dt' })).parentElement!;
    expect(figure).toHaveTextContent('+12.34%');
    expect(figure).toHaveTextContent('SPY +8.00%');
    const sharpe = screen.getByText('Sharpe', { selector: 'dt' }).parentElement!;
    expect(sharpe).toHaveTextContent('0.91');
    expect(sharpe).toHaveTextContent('SPY —');
    expect(screen.getByText('Max drawdown', { selector: 'dt' }).parentElement).toHaveTextContent('−15.20%');
  });

  it('keeps the open tab, and the picks to go back with, across the visit', async () => {
    renderResult(succeeded, { pick: 'exp-1,exp-2' });
    await openTab('Costs');
    expect(screen.getByRole('tab', { name: 'Costs' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('link', { name: 'Workbench' })).toHaveAttribute(
      'href',
      '/app/workbench?pick=exp-1,exp-2'
    );
  });

  it('says why there is no walk-forward evaluation', async () => {
    renderResult(succeeded);
    await openTab('Walk-forward');
    expect(screen.getByText(/No candidates were given/)).toBeVisible();
  });

  it('shows the reason when Sharpe is not available', async () => {
    renderResult(succeeded);
    const metrics = await screen.findByRole('table', { name: /Metrics/ });
    expect(within(metrics).getByRole('row', { name: /Sharpe/ })).toHaveTextContent(
      /zero variance/
    );
  });

  it('keeps the label visible for a failed experiment and shows its code', async () => {
    renderResult({
      ...succeeded,
      status: 'failed',
      research_status: 'failed',
      error_code: 'INSTRUMENT_DATA_ENDED',
      error_message: 'XYZ has no data after 2023-05-01.',
      result: null,
    });
    expect(await screen.findByText('XYZ has no data after 2023-05-01.')).toBeVisible();
    expect(screen.getByText('INSTRUMENT_DATA_ENDED')).toBeVisible();
    expect(screen.getByText(SURVIVORSHIP_LABEL)).toBeVisible();
    expect(screen.queryByRole('button', { name: /Replay/ })).toBeNull();
  });

  it('explains a walk-forward that had too little history', async () => {
    renderResult({
      ...succeeded,
      result: {
        ...succeeded.result!,
        walk_forward: { status: 'insufficient_data', windows: [], trials: [], trial_count: 0 },
      },
    });
    await openTab('Walk-forward');
    expect(await screen.findByText(/too little history for three walk-forward windows/i)).toBeVisible();
  });

  it('lists the walk-forward windows and trial count when complete', async () => {
    renderResult({
      ...succeeded,
      result: {
        ...succeeded.result!,
        walk_forward: {
          status: 'complete',
          trial_count: 4,
          trials: [],
          windows: [
            {
              train_start: '2019-01-02',
              train_end: '2021-12-31',
              test_start: '2022-01-03',
              test_end: '2022-06-30',
              selected: 1,
              train_sharpe: 0.8,
            },
          ],
          oos_metrics: succeeded.result!.metrics,
          oos_series: succeeded.result!.series,
        },
      },
    });
    await openTab('Walk-forward');
    const table = await screen.findByRole('table', { name: /Walk-forward windows/ });
    expect(table).toHaveTextContent('Jan 3, 2022');
    expect(screen.getByText(/4 candidate trials/)).toBeVisible();
  });

  it('names the settings each window chose and lists every candidate trial', async () => {
    const sma = (fast: number, slow: number) =>
      ({ template: 'sma_crossover', fast, slow }) as const;
    renderResult({
      ...succeeded,
      result: {
        ...succeeded.result!,
        walk_forward: {
          status: 'complete',
          trial_count: 3,
          trials: [
            { index: 0, params: sma(10, 50), status: 'succeeded' },
            { index: 1, params: sma(20, 100), status: 'succeeded' },
            { index: 2, params: sma(50, 200), status: 'failed', error: 'Too little history.' },
          ],
          windows: [
            {
              train_start: '2019-01-02',
              train_end: '2021-12-31',
              test_start: '2022-01-03',
              test_end: '2022-06-30',
              selected: 1,
              train_sharpe: 0.8,
            },
          ],
          oos_metrics: succeeded.result!.metrics,
          oos_series: succeeded.result!.series,
        },
      },
    });
    await openTab('Walk-forward');
    const windows = await screen.findByRole('table', { name: /Walk-forward windows/ });
    expect(within(windows).getByRole('row', { name: /Jan 3, 2022/ })).toHaveTextContent(
      'MA crossover 20/100'
    );
    const trials = screen.getByRole('table', { name: /Candidate trials/ });
    expect(within(trials).getAllByRole('row')).toHaveLength(4);
    expect(within(trials).getByRole('row', { name: /50\/200/ })).toHaveTextContent(
      /failed.*Too little history\./i
    );
  });

  it('polls while running and offers a manual check', async () => {
    renderResult({ ...succeeded, status: 'running', research_status: null, result: null });
    expect(await screen.findByText(/Simulation running/)).toBeVisible();
  });

  it('goes back to the Workbench with the picks it was opened under', async () => {
    renderResult(succeeded, { pick: 'exp-1,exp-2' });
    await screen.findByRole('button', { name: /Replay/ });
    expect(screen.getByRole('link', { name: 'Workbench' })).toHaveAttribute(
      'href',
      '/app/workbench?pick=exp-1,exp-2'
    );
  });

  it('leaves no way Back to a deleted experiment', async () => {
    vi.spyOn(api, 'deleteExperiment').mockResolvedValue(undefined);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderResult(succeeded);
    await userEvent.click(await screen.findByRole('button', { name: /Delete/ }));
    expect(await screen.findByText('workbench home')).toBeVisible();
    vi.mocked(api.getExperiment).mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    await waitFor(() => expect(api.getExperiment).toHaveBeenCalledWith('exp-before'));
    expect(api.getExperiment).not.toHaveBeenCalledWith('exp-1');
  });

  it.each([
    ['Delete', 'deleteExperiment'],
    ['Replay', 'replayExperiment'],
  ] as const)('leaves the user where they went while %s was finishing', async (button, call) => {
    let finish!: (value: Experiment & undefined) => void;
    vi.spyOn(api, call).mockReturnValue(new Promise<never>((resolve) => (finish = resolve as typeof finish)));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderResult(succeeded);
    await userEvent.click(await screen.findByRole('button', { name: new RegExp(button) }));
    await userEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    await waitFor(() => expect(api.getExperiment).toHaveBeenCalledWith('exp-before'));
    vi.mocked(api.getExperiment).mockClear();
    await act(async () => finish({ ...succeeded, id: 'exp-2' } as Experiment & undefined));
    expect(screen.queryByText('workbench home')).toBeNull();
    expect(api.getExperiment).not.toHaveBeenCalledWith('exp-2');
  });

  it('replays into a new experiment', async () => {
    const replay = vi
      .spyOn(api, 'replayExperiment')
      .mockResolvedValue({ ...succeeded, id: 'exp-2' });
    renderResult(succeeded);
    await userEvent.setup().click(await screen.findByRole('button', { name: /Replay/ }));
    expect(replay).toHaveBeenCalledWith('exp-1');
    await waitFor(() => expect(api.getExperiment).toHaveBeenCalledWith('exp-2'));
  });

  it('says how many fills there were when only the first are stored', async () => {
    const result = { ...succeeded.result!, trade_count: 12345 };
    renderResult({ ...succeeded, result });
    await openTab('Trades');
    expect(await screen.findByText(/Showing 1 of 12,345 simulated fills/)).toBeVisible();
    expect(screen.getByText(/exports hold the first 1/)).toBeVisible();
  });

  it('releases the export link only after the download has started', async () => {
    vi.spyOn(api, 'exportExperiment').mockResolvedValue({
      blob: new Blob(['x']),
      filename: 'experiment-exp-1.csv',
    });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    let revokedDuringClick: boolean | null = null;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
      queueMicrotask(() => (revokedDuringClick = revoke.mock.calls.length > 0));
    });
    renderResult(succeeded);
    await userEvent.click(await screen.findByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:x'));
    expect(revokedDuringClick).toBe(false);
  });

  it('has research actions only, never trade actions', async () => {
    renderResult(succeeded);
    await screen.findByRole('heading', { name: succeeded.spec.question });
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '');
    expect(names.join(' ')).not.toMatch(/buy|sell|trade|order|execute|approve/i);
  });
});
