import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as companies from '../../api/companies';
import * as api from '../../api/experiments';
import * as researchRuns from '../../api/researchRuns';
import { ApiError } from '../../api/researchRuns';
import { msftInformationalRunV3 } from '../../test/fixtures';
import { toSymbols } from '../../test/symbols';
import type { Experiment, ExperimentPlan } from '../../types/experiments';
import { SURVIVORSHIP_LABEL } from '../../types/experiments';
import NewExperimentPage from './NewExperimentPage';
import { readSession, writeSession } from '../../lib/sessionState';

const auth = vi.hoisted(() => ({ owner: 'owner-1' }));
vi.mock('../../context/AuthContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../context/AuthContext')>()),
  useAuth: () => ({ user: { id: auth.owner } }),
}));

const plan: ExperimentPlan = {
  end: '2024-12-31',
  fetch_start: '2019-12-31',
  sessions: 1258,
  warmup_sessions: 1,
  windows: 3,
  candidates: 2,
  engine_invocations: 7,
  warnings: ['NVDA starts after the start date.'],
};

function ResultProbe() {
  return <span>result {useParams().experimentId}</span>;
}

function BackButton() {
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>Browser back</button>;
}

function renderPage(url = '/app/workbench/new') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // A fresh element each time, so a rerender reaches the page (an identical one is skipped).
  const tree = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/workbench', url]} initialIndex={1}>
        <BackButton />
        <Routes>
          <Route path="/app/workbench" element={<span>experiments list</span>} />
          <Route path="/app/workbench/new" element={<NewExperimentPage />} />
          <Route path="/app/workbench/:experimentId" element={<ResultProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(tree());
  return { ...view, again: () => view.rerender(tree()) };
}

async function fillValidForm() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(/^Question/), 'How did a hold do?');
  await user.type(screen.getByLabelText(/^Symbols/), 'AAPL MSFT');
  await user.type(screen.getByLabelText(/^Start/), '2020-01-02');
  return user;
}

beforeEach(() => {
  vi.spyOn(api, 'planExperiment').mockResolvedValue(plan);
  vi.spyOn(researchRuns, 'listSymbols').mockResolvedValue([]);
  vi.spyOn(companies, 'listCompanies').mockResolvedValue({
    updated: '2026-12-24',
    companies: [
      ['MSFT', 'Microsoft Corp', 'Nasdaq', 'Software', 'WA', []],
      ['F', 'Ford Motor Co', 'NYSE', 'Motor vehicles', 'MI', []],
      ['AAPL', 'Apple Inc.', 'Nasdaq', 'Computers', 'CA', []],
    ],
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  auth.owner = 'owner-1';
});

describe('NewExperimentPage', () => {
  it('has a way back, and no link to itself', () => {
    renderPage();
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /New experiment|Continue draft/ })).toBeNull();
  });

  it('names the hold template without trade words, and shows the survivorship label', () => {
    renderPage();
    expect(screen.getByRole('radio', { name: 'Equal-weight hold' })).toBeChecked();
    expect(document.body.textContent).not.toMatch(/\b(buy|sell)\b/i);
    expect(screen.getByText(SURVIVORSHIP_LABEL)).toBeVisible();
  });

  it('shows field errors that name the field and calls nothing', async () => {
    const createSpy = vi.spyOn(api, 'createExperiment');
    renderPage();
    await userEvent.setup().click(screen.getByRole('button', { name: /Run simulation/ }));
    expect(screen.getByLabelText(/^Question/)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText(/^Question/)).toHaveAccessibleDescription(/^Question: required/);
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('announces field errors and moves focus to the first invalid field', async () => {
    renderPage();
    await userEvent.setup().click(screen.getByRole('button', { name: /Run simulation/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('Fix the marked fields');
    expect(screen.getByLabelText(/^Question/)).toHaveFocus();
  });

  it('announces a repeated failure again with a fresh alert', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Run simulation/ }));
    const first = screen.getByRole('alert');
    await user.click(screen.getByRole('button', { name: /Run simulation/ }));
    expect(screen.getByRole('alert')).toHaveTextContent(first.textContent ?? '');
    expect(screen.getByRole('alert')).not.toBe(first);
  });

  it('shows the plan by itself, without the texts and without starting anything', async () => {
    const createSpy = vi.spyOn(api, 'createExperiment');
    renderPage();
    const panel = screen.getByRole('region', { name: 'Plan' });
    expect(panel).toHaveTextContent('Question: required');
    expect(panel).toHaveTextContent('Start: choose a date.');
    const user = await fillValidForm();
    await waitFor(() => expect(panel).toHaveTextContent('1,258'));
    expect(panel).toHaveTextContent(/Walk-forward windows\s*3/);
    expect(panel).toHaveTextContent(/Candidates\s*2/);
    expect(panel).toHaveTextContent('NVDA starts after the start date.');
    expect(panel).toHaveTextContent('Start with equal parts of AAPL, MSFT and hold them to the end, from Jan 2, 2020 to the latest session, against SPY, at 10 bps per side.');
    expect(panel).not.toHaveTextContent('Still needed');
    expect(screen.getByRole('status')).toHaveTextContent('Plan ready: 1,258 sessions');

    // The texts change nothing about it, so they ask for nothing.
    await user.type(screen.getByLabelText(/^Notes/), 'Private');
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(api.planExperiment).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(vi.mocked(api.planExperiment).mock.calls)).not.toMatch(/How did|Private/);
    expect(createSpy).not.toHaveBeenCalled();

    // Without symbols there is no plan to show.
    await user.click(screen.getByRole('button', { name: 'Remove AAPL' }));
    await user.click(screen.getByRole('button', { name: 'Remove MSFT' }));
    expect(panel).not.toHaveTextContent('1,258');
    expect(panel).toHaveTextContent('Symbols: enter 1 to 50 tickers.');
  });

  it('says why a plan is refused, and forgets it once the form changes', async () => {
    vi.mocked(api.planExperiment).mockRejectedValue(
      new ApiError(422, { code: 'HISTORY_TOO_SHORT', message: 'History starts on 2016-01-04.', retryable: false }),
    );
    renderPage();
    const user = await fillValidForm();
    const panel = screen.getByRole('region', { name: 'Plan' });
    await waitFor(() => expect(panel).toHaveTextContent('History starts on 2016-01-04.'));
    expect(panel).toHaveTextContent('HISTORY_TOO_SHORT');
    vi.mocked(api.planExperiment).mockResolvedValue(plan);
    await user.click(screen.getByRole('button', { name: 'Last 5 years' }));
    expect(panel).not.toHaveTextContent('HISTORY_TOO_SHORT');
    await waitFor(() => expect(panel).toHaveTextContent('1,258'));
  });

  it('blocks a duplicate submit and opens the result when accepted', async () => {
    let accept: (value: Experiment) => void = () => {};
    const createSpy = vi
      .spyOn(api, 'createExperiment')
      .mockReturnValue(new Promise((resolve) => (accept = resolve)));
    renderPage();
    const user = await fillValidForm();
    const run = screen.getByRole('button', { name: /Run simulation/ });
    await user.click(run);
    await user.click(run);
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(run).toBeDisabled();
    accept({ id: 'exp-new' } as Experiment);
    expect(await screen.findByText('result exp-new')).toBeVisible();
    // The form is spent: Back goes to the list, not to an empty form.
    await user.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(screen.getByText('experiments list')).toBeVisible();
  });

  it('leaves the user where they went while the experiment was being accepted', async () => {
    let accept: (value: Experiment) => void = () => {};
    vi.spyOn(api, 'createExperiment').mockReturnValue(new Promise((resolve) => (accept = resolve)));
    renderPage();
    const user = await fillValidForm();
    await user.click(screen.getByRole('button', { name: /Run simulation/ }));
    await user.click(screen.getByRole('button', { name: 'Browser back' }));
    accept({ id: 'exp-new' } as Experiment);
    // Spent all the same: the draft goes, so the list offers a new experiment.
    await waitFor(() => expect(readSession('workbench-draft', 'owner-1')).toBeUndefined());
    expect(screen.getByText('experiments list')).toBeVisible();
  });

  it('explains a refusal with its code', async () => {
    vi.spyOn(api, 'createExperiment').mockRejectedValue(
      new ApiError(409, {
        code: 'EXPERIMENT_IN_FLIGHT',
        message: 'An experiment is already running. Wait for it to finish.',
        retryable: false,
      })
    );
    renderPage();
    const user = await fillValidForm();
    await user.click(screen.getByRole('button', { name: /Run simulation/ }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/already running/)
    );
    expect(screen.getByRole('alert')).toHaveTextContent('EXPERIMENT_IN_FLIGHT');
  });

});

describe('NewExperimentPage draft', () => {
  it('keeps a half-filled form after leaving the page and coming back', async () => {
    const view = renderPage();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/^Question/), 'Half a question');
    await user.click(screen.getByRole('radio', { name: 'Momentum, top k' }));
    view.unmount();

    renderPage();
    expect(screen.getByLabelText(/^Question/)).toHaveValue('Half a question');
    expect(screen.getByRole('radio', { name: 'Momentum, top k' })).toBeChecked();
    expect(screen.getByLabelText(/^Benchmark/)).toHaveValue('SPY');
  });

  it("does not show one owner's draft to another", async () => {
    const view = renderPage();
    await userEvent.setup().type(screen.getByLabelText(/^Question/), 'Mine');
    view.unmount();

    auth.owner = 'owner-2';
    renderPage();
    expect(screen.getByLabelText(/^Question/)).toHaveValue('');
  });

  it('drops the draft once the experiment is accepted', async () => {
    vi.spyOn(api, 'createExperiment').mockResolvedValue({ id: 'exp-new' } as Experiment);
    const view = renderPage();
    const user = await fillValidForm();
    await user.click(screen.getByRole('button', { name: /Run simulation/ }));
    await screen.findByText('result exp-new');
    view.unmount();

    renderPage();
    expect(screen.getByLabelText(/^Question/)).toHaveValue('');
  });

  it("starts a fresh form when the owner changes under the open page, and never files the old draft as theirs", async () => {
    const view = renderPage();
    await userEvent.setup().type(screen.getByLabelText(/^Question/), 'Confidential');
    auth.owner = 'owner-2';
    view.again();
    expect(screen.getByLabelText(/^Question/)).toHaveValue('');
    await userEvent.setup().type(screen.getByLabelText(/^Question/), 'B');
    expect(readSession<{ question: string }>('workbench-draft', 'owner-2')?.question).toBe('B');
  });

  it('restores only values the form can show', () => {
    writeSession('workbench-draft', 'owner-1', {
      question: 'Kept',
      template: 'renamed_template',
      lookback: '999',
      symbols: 42,
    });
    renderPage();
    expect(screen.getByLabelText(/^Question/)).toHaveValue('Kept');
    expect(screen.getByRole('radio', { name: 'Equal-weight hold' })).toBeChecked();
    // The hold template has no candidates grid; an unknown one would show it beside 'hold'.
    expect(screen.queryByLabelText(/^Candidates/)).toBeNull();
    expect(chosen()).toEqual([]);
  });
});

/** The tickers in the box, in order. */
const chosen = () =>
  within(screen.getByRole('region', { name: /Symbols and period/ }))
    .queryAllByRole('button', { name: /^Remove / })
    .map((b) => b.getAttribute('aria-label')!.replace('Remove ', ''));

describe('NewExperimentPage symbols', () => {
  it('adds a typed ticker, several at once, and a company by its name', async () => {
    renderPage();
    const user = userEvent.setup();
    const box = screen.getByLabelText(/^Symbols/);
    await user.type(box, 'nvda{Enter}');
    expect(chosen()).toEqual(['NVDA']);
    // A comma ends a ticker; one that is there already is not added twice.
    await user.type(box, 'spy,NVDA qqq{Enter}');
    expect(chosen()).toEqual(['NVDA', 'SPY', 'QQQ']);

    await user.type(box, 'ford');
    expect(await screen.findByRole('option', { name: /Ford Motor/ })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Enter}');
    expect(chosen()).toEqual(['NVDA', 'SPY', 'QQQ', 'F']);
    expect(box).toHaveFocus();
    expect(screen.queryByRole('listbox')).toBeNull();

    await user.type(box, 'app');
    await user.click(await screen.findByRole('option', { name: /Apple/ }));
    expect(chosen()).toEqual(['NVDA', 'SPY', 'QQQ', 'F', 'AAPL']);
    // It no longer offers what is there.
    await user.type(box, 'apple');
    expect(screen.queryByRole('option')).toBeNull();
  });

  it('marks another option with the arrows, and Escape keeps the text as typed', async () => {
    renderPage();
    const user = userEvent.setup();
    const box = screen.getByLabelText(/^Symbols/);
    await user.type(box, 'o');
    await screen.findByRole('option', { name: /Microsoft/ });
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(chosen()).toEqual(['F']);
    await user.type(box, 'micro{Escape}{Enter}');
    expect(chosen()).toEqual(['F', 'MICRO']);
  });

  it('takes a pasted list, but looks up a pasted name', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByLabelText(/^Symbols/));
    await user.paste('AAPL, MSFT;NVDA');
    expect(chosen()).toEqual(['AAPL', 'MSFT', 'NVDA']);
    await user.paste('ko\npep');
    expect(chosen()).toEqual(['AAPL', 'MSFT', 'NVDA', 'KO', 'PEP']);
    await user.paste('Ford Motor');
    await user.click(await screen.findByRole('option', { name: /Ford Motor/ }));
    expect(chosen()).toEqual(['AAPL', 'MSFT', 'NVDA', 'KO', 'PEP', 'F']);
  });

  it('adds what was typed on leaving the box, and removes with Backspace or a click', async () => {
    renderPage();
    const user = userEvent.setup();
    const box = screen.getByLabelText(/^Symbols/);
    await user.type(box, 'AAPL MSFT NVDA');
    expect(chosen()).toEqual([]);
    await user.tab();
    expect(chosen()).toEqual(['AAPL', 'MSFT', 'NVDA']);
    await user.click(screen.getByRole('button', { name: 'Remove MSFT' }));
    expect(chosen()).toEqual(['AAPL', 'NVDA']);
    expect(box).toHaveFocus();
    await user.keyboard('{Backspace}');
    expect(chosen()).toEqual(['AAPL']);
  });

  it("offers the user's own symbols, and moves on to the next as they are added", async () => {
    vi.mocked(researchRuns.listSymbols).mockResolvedValue(
      toSymbols(['A', 'B', 'C', 'D', 'E', 'G'].map((symbol) => ({ ...msftInformationalRunV3, symbol, run_id: symbol }))),
    );
    renderPage();
    const user = userEvent.setup();
    const quick = await screen.findByRole('group', { name: 'From your symbols' });
    const offered = () => within(quick).getAllByRole('button').map((b) => b.textContent);
    expect(offered()).toEqual(['+ A', '+ B', '+ C', '+ D', '+ E']);
    await user.click(within(quick).getByRole('button', { name: 'Add B' }));
    expect(chosen()).toEqual(['B']);
    expect(offered()).toEqual(['+ A', '+ C', '+ D', '+ E', '+ G']);
    within(quick).getByRole('button', { name: 'Add C' }).focus();
    await user.keyboard('{Enter}');
    expect(chosen()).toEqual(['B', 'C']);
    expect(screen.getByLabelText(/^Symbols/)).toHaveFocus();
    // Text left in the box settles first, and the button still means what it said.
    await user.type(screen.getByLabelText(/^Symbols/), 'A');
    await user.click(within(quick).getByRole('button', { name: 'Add D' }));
    expect(chosen()).toEqual(['B', 'C', 'A', 'D']);
  });
});

describe('NewExperimentPage period and template', () => {
  it('fills the start date and leaves the end at the latest session', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/^End date/), '2024-12-31');
    const five = screen.getByRole('button', { name: 'Last 5 years' });
    await user.click(five);
    const now = new Date();
    expect(screen.getByLabelText(/^Start date/)).toHaveDisplayValue(new RegExp(`^${now.getUTCFullYear() - 5}-`));
    expect(screen.getByLabelText(/^End date/)).toHaveValue('');
    expect(five).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Last 10 years' })).toBeNull();
  });

  it('shows the settings of the chosen template and keeps the candidates of each', async () => {
    renderPage();
    const user = userEvent.setup();
    expect(screen.queryByLabelText(/^Candidates/)).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Moving-average crossover' }));
    expect(screen.getByLabelText(/^Fast average/)).toHaveValue(50);
    await user.type(screen.getByLabelText(/^Candidates/), '20, 100{Enter}20/200{Enter}30');
    await user.tab();
    const removes = () => screen.queryAllByRole('button', { name: /^Remove / }).map((b) => b.getAttribute('aria-label'));
    expect(removes()).toEqual(['Remove 20 / 100', 'Remove 20 / 200', 'Remove 30']);
    await user.click(screen.getByLabelText(/^Candidates/));
    await user.keyboard('{Backspace}');
    expect(removes()).toEqual(['Remove 20 / 100', 'Remove 20 / 200']);

    await user.click(screen.getByRole('radio', { name: 'Momentum, top k' }));
    expect(screen.getByLabelText(/^Lookback/)).toHaveValue('252');
    expect(removes()).toEqual([]);
    await user.click(screen.getByRole('radio', { name: 'Equal-weight hold' }));
    await user.click(screen.getByRole('radio', { name: 'Moving-average crossover' }));
    expect(removes()).toEqual(['Remove 20 / 100', 'Remove 20 / 200']);

    // Clearing forgets those of every template.
    await user.click(screen.getByRole('button', { name: 'Clear form' }));
    await user.click(screen.getByRole('radio', { name: 'Moving-average crossover' }));
    expect(removes()).toEqual([]);
  });

  it('sends the experiment the form describes', async () => {
    const createSpy = vi.spyOn(api, 'createExperiment').mockResolvedValue({ id: 'exp-new' } as Experiment);
    renderPage();
    const user = await fillValidForm();
    await user.click(screen.getByRole('radio', { name: 'Moving-average crossover' }));
    await user.type(screen.getByLabelText(/^Candidates/), '20 100');
    await user.click(screen.getByRole('button', { name: 'Run simulation' }));
    await screen.findByText('result exp-new');
    expect(createSpy).toHaveBeenCalledWith({
      question: 'How did a hold do?',
      hypothesis: '',
      notes: '',
      symbols: ['AAPL', 'MSFT'],
      benchmark: 'SPY',
      start: '2020-01-02',
      end: null,
      strategy: { template: 'sma_crossover', fast: 50, slow: 200 },
      cost_bps: 10,
      candidates: [{ template: 'sma_crossover', fast: 20, slow: 100 }],
    });
  });
});

describe('NewExperimentPage clearing', () => {
  it('clears the form and its draft, announces it and returns focus to the first field', async () => {
    renderPage();
    const user = userEvent.setup();
    const clear = screen.getByRole('button', { name: 'Clear form' });
    expect(clear).toBeDisabled();
    await user.type(screen.getByLabelText(/^Question/), 'Half a question');
    await user.click(screen.getByRole('button', { name: /Run simulation/ }));
    expect(screen.getByLabelText(/^Symbols/)).toHaveAttribute('aria-invalid', 'true');

    await user.click(clear);
    expect(screen.getByLabelText(/^Question/)).toHaveValue('');
    expect(screen.getByLabelText(/^Symbols/)).not.toHaveAttribute('aria-invalid');
    expect(screen.getByRole('status')).toHaveTextContent('Form cleared');
    expect(screen.getByLabelText(/^Question/)).toHaveFocus();
    expect(readSession('workbench-draft', 'owner-1')).toBeUndefined();
    expect(clear).toBeDisabled();
  });

  it('can clear the errors of an empty form', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Run simulation/ }));
    expect(screen.getByLabelText(/^Question/)).toHaveAttribute('aria-invalid', 'true');
    await user.click(screen.getByRole('button', { name: 'Clear form' }));
    expect(screen.getByLabelText(/^Question/)).not.toHaveAttribute('aria-invalid');
    expect(screen.getByRole('button', { name: 'Clear form' })).toBeDisabled();
  });
});
