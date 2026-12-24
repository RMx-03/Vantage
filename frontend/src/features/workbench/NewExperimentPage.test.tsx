import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../api/experiments';
import { ApiError } from '../../api/researchRuns';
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
    expect(screen.getByRole('option', { name: /Equal-weight hold/ })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\b(buy|sell)\b/i);
    expect(screen.getByText(SURVIVORSHIP_LABEL)).toBeVisible();
  });

  it('shows field errors that name the field and calls nothing', async () => {
    const planSpy = vi.spyOn(api, 'planExperiment');
    renderPage();
    await userEvent.setup().click(screen.getByRole('button', { name: /Preview/ }));
    expect(screen.getByText(/Question: /)).toBeVisible();
    expect(screen.getByLabelText(/^Question/)).toHaveAttribute('aria-invalid', 'true');
    expect(planSpy).not.toHaveBeenCalled();
  });

  it('announces field errors and moves focus to the first invalid field', async () => {
    renderPage();
    await userEvent.setup().click(screen.getByRole('button', { name: /Run simulation/ }));
    expect(screen.getByRole('alert')).toHaveTextContent(/fix \d+ fields?/i);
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

  it('previews sessions, windows and candidates without submitting', async () => {
    const planSpy = vi.spyOn(api, 'planExperiment').mockResolvedValue(plan);
    const createSpy = vi.spyOn(api, 'createExperiment');
    renderPage();
    const user = await fillValidForm();
    await user.click(screen.getByRole('button', { name: /Preview/ }));
    const preview = await screen.findByRole('region', { name: /Plan preview/ });
    expect(preview).toHaveTextContent('1,258');
    expect(preview).toHaveTextContent(/Walk-forward windows\s*3/);
    expect(preview).toHaveTextContent(/Candidates\s*2/);
    expect(preview).toHaveTextContent('NVDA starts after the start date.');
    expect(preview).toHaveTextContent(SURVIVORSHIP_LABEL);
    expect(planSpy).toHaveBeenCalledTimes(1);
    expect(createSpy).not.toHaveBeenCalled();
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
    await user.selectOptions(screen.getByLabelText(/^Template/), 'momentum_top_k');
    view.unmount();

    renderPage();
    expect(screen.getByLabelText(/^Question/)).toHaveValue('Half a question');
    expect(screen.getByLabelText(/^Template/)).toHaveValue('momentum_top_k');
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
    expect(screen.getByLabelText(/^Template/)).toHaveValue('buy_and_hold');
    // The hold template has no candidates grid; an unknown one would show it beside 'hold'.
    expect(screen.queryByLabelText(/^Candidates/)).toBeNull();
    expect(screen.getByLabelText(/^Symbols/)).toHaveValue('');
  });
});

describe('NewExperimentPage clearing', () => {
  it('clears the form and its draft, announces it and returns focus to the first field', async () => {
    renderPage();
    const user = userEvent.setup();
    const clear = screen.getByRole('button', { name: 'Clear form' });
    expect(clear).toBeDisabled();
    await user.type(screen.getByLabelText(/^Question/), 'Half a question');
    await user.click(screen.getByRole('button', { name: /Preview/ }));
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
    await user.click(screen.getByRole('button', { name: /Preview/ }));
    expect(screen.getByLabelText(/^Question/)).toHaveAttribute('aria-invalid', 'true');
    await user.click(screen.getByRole('button', { name: 'Clear form' }));
    expect(screen.getByLabelText(/^Question/)).not.toHaveAttribute('aria-invalid');
    expect(screen.getByRole('button', { name: 'Clear form' })).toBeDisabled();
  });
});
