import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigationType, useParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../api/experiments';
import type { ExperimentSummary } from '../../types/experiments';
import { SURVIVORSHIP_LABEL } from '../../types/experiments';
import WorkbenchPage from './WorkbenchPage';
import { writeSession } from '../../lib/sessionState';
import { EMPTY_FORM } from './specBuilder';

vi.mock('../../context/AuthContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../context/AuthContext')>()),
  useAuth: () => ({ user: { id: 'owner-1' } }),
}));

const summary: ExperimentSummary = {
  id: 'exp-old',
  status: 'succeeded',
  research_status: 'informational',
  created_at: '2026-11-21T10:00:00Z',
  question: 'Earlier question',
  template: 'buy_and_hold',
  symbols: ['AAPL', 'MSFT'],
  start: '2020-01-02',
  end: '2024-12-31',
};

function ResultProbe() {
  const { state } = useLocation();
  return <span>result {useParams().experimentId}, picks {(state as { pick?: string } | null)?.pick}</span>;
}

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

function renderPage(url = '/app/workbench') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app', url]} initialIndex={1}>
        <LocationProbe />
        <Routes>
          <Route path="/app/workbench" element={<WorkbenchPage />} />
          <Route path="/app/workbench/new" element={<span>new experiment form</span>} />
          <Route path="/app/workbench/:experimentId" element={<ResultProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.spyOn(api, 'listExperiments').mockResolvedValue([summary]);
});

afterEach(() => vi.restoreAllMocks());

describe('WorkbenchPage', () => {
  it('always shows the survivorship label and the owner history', async () => {
    renderPage();
    expect(screen.getAllByText(SURVIVORSHIP_LABEL).length).toBeGreaterThan(0);
    const link = await screen.findByRole('link', { name: /Earlier question/ });
    expect(link).toHaveAttribute('href', '/app/workbench/exp-old');
    // Every saved experiment (quota 25) must be reachable, so ask for the server cap.
    expect(api.listExperiments).toHaveBeenCalledWith(50);
  });

  it('opens on the experiments, with the form one click away', async () => {
    renderPage();
    const row = await screen.findByRole('row', { name: /Earlier question/ });
    expect(within(row).getByText('Equal-weight hold', { selector: 'td' })).toBeInTheDocument();
    expect(within(row).getByText('informational')).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Question/)).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: 'New experiment' }));
    expect(screen.getByText('new experiment form')).toBeVisible();
  });

  it('says when a draft is waiting', () => {
    writeSession('workbench-draft', 'owner-1', { ...EMPTY_FORM, question: 'Half' });
    renderPage();
    expect(screen.getByRole('link', { name: 'Continue draft' })).toHaveAttribute('href', '/app/workbench/new');
    expect(screen.queryByRole('link', { name: 'New experiment' })).toBeNull();
  });

  it('opens a result from anywhere on its row, with the picks to come back to', async () => {
    renderPage('/app/workbench?pick=exp-old');
    const row = await screen.findByRole('row', { name: /Earlier question/ });
    await userEvent.click(within(row).getByText('informational'));
    expect(screen.getByText('result exp-old, picks exp-old')).toBeVisible();
  });

  it('names the status in words, and shows the progress of one without a result yet', async () => {
    vi.spyOn(api, 'listExperiments').mockResolvedValue([
      { ...summary, id: 'a', research_status: 'insufficient_data' },
      { ...summary, id: 'b', research_status: null, status: 'running' },
    ]);
    renderPage();
    expect(await screen.findByText('insufficient data')).toBeInTheDocument();
    expect(screen.getByText('running')).toBeInTheDocument();
  });

  it('keeps New experiment when the list is empty or cannot load, and tries again', async () => {
    vi.mocked(api.listExperiments).mockRejectedValueOnce(new Error('down')).mockResolvedValue([]);
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Your experiments could not be loaded.');
    expect(screen.getByRole('link', { name: 'New experiment' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/No experiments yet/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'New experiment' })).toBeVisible();
  });

  it('links to compare once 2 to 4 experiments are picked', async () => {
    vi.spyOn(api, 'listExperiments').mockResolvedValue([
      summary,
      { ...summary, id: 'exp-b', question: 'Second question' },
    ]);
    renderPage();
    const user = userEvent.setup();
    expect(screen.queryByRole('link', { name: /Compare/ })).toBeNull();
    await user.click(await screen.findByRole('checkbox', { name: /Earlier question/ }));
    await user.click(screen.getByRole('checkbox', { name: /Second question/ }));
    expect(screen.getByRole('link', { name: /Compare 2/ })).toHaveAttribute(
      'href',
      '/app/workbench/compare?ids=exp-old,exp-b'
    );
  });

  it('keeps both of two picks made before the page re-renders', async () => {
    vi.spyOn(api, 'listExperiments').mockResolvedValue([
      summary,
      { ...summary, id: 'exp-b', question: 'Second question' },
    ]);
    renderPage();
    const first = await screen.findByRole('checkbox', { name: /Earlier question/ });
    act(() => {
      fireEvent.click(first);
      fireEvent.click(screen.getByRole('checkbox', { name: /Second question/ }));
    });
    expect(screen.getByRole('link', { name: /Compare 2/ })).toBeInTheDocument();
  });

  it('keeps the picks in the url without adding a Back step, and reads them back', async () => {
    vi.spyOn(api, 'listExperiments').mockResolvedValue([
      summary,
      { ...summary, id: 'exp-b', question: 'Second question' },
    ]);
    const view = renderPage();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('checkbox', { name: /Earlier question/ }));
    await user.click(screen.getByRole('checkbox', { name: /Second question/ }));
    expect(location.search).toBe('?pick=exp-old%2Cexp-b');
    expect(location.navType).toBe('REPLACE');
    view.unmount();

    renderPage('/app/workbench?pick=exp-old,exp-b,exp-gone');
    expect(await screen.findByRole('checkbox', { name: /Earlier question/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Second question/ })).toBeChecked();
    // An id the list no longer has is not counted.
    expect(screen.getByRole('link', { name: /Compare 2/ })).toHaveAttribute(
      'href',
      '/app/workbench/compare?ids=exp-old,exp-b'
    );
  });

  it('filters by question, template or symbol, says how many, and remembers it', async () => {
    vi.spyOn(api, 'listExperiments').mockResolvedValue([
      summary,
      { ...summary, id: 'exp-b', question: 'Second question', template: 'momentum_top_k', symbols: ['NVDA', 'AMD', 'KO', 'PEP'] },
    ]);
    const view = renderPage('/app/workbench?pick=exp-old,exp-b');
    const user = userEvent.setup();
    const questions = () => screen.getAllByRole('link', { name: /question/ }).map((a) => a.textContent);
    const box = await screen.findByRole('searchbox', { name: 'Filter your experiments' });
    expect(screen.getByRole('status')).toHaveTextContent(/^2$/);
    for (const [text, left] of [
      ['earlier', ['Earlier question']],
      ['momentum', ['Second question']],
      ['msf', ['Earlier question']],
    ] as const) {
      await user.clear(box);
      await user.type(box, text);
      expect(questions()).toEqual(left);
    }
    expect(screen.getByRole('status')).toHaveTextContent('1 of 2');
    // A pick the filter hides still counts.
    expect(screen.getByRole('link', { name: 'Compare 2' })).toBeVisible();
    view.unmount();

    renderPage();
    expect(await screen.findByRole('searchbox', { name: 'Filter your experiments' })).toHaveValue('msf');
    await user.type(screen.getByRole('searchbox', { name: 'Filter your experiments' }), 'xx');
    expect(screen.getByText('None of your experiments matches.')).toBeVisible();
  });

  it('names the first symbols and counts the rest', async () => {
    vi.spyOn(api, 'listExperiments').mockResolvedValue([{ ...summary, symbols: ['NVDA', 'AMD', 'KO', 'PEP', 'F'] }]);
    renderPage();
    expect(await screen.findByRole('cell', { name: 'NVDA, AMD, KO +2' })).toHaveAttribute('title', 'NVDA, AMD, KO, PEP, F');
    expect(screen.getByRole('cell', { name: 'Jan 2, 2020 → Dec 31, 2024' })).toBeInTheDocument();
  });

  it('clears the picks from the url', async () => {
    vi.spyOn(api, 'listExperiments').mockResolvedValue([
      summary,
      { ...summary, id: 'exp-b', question: 'Second question' },
    ]);
    renderPage('/app/workbench?pick=exp-old,exp-b');
    expect(await screen.findByRole('checkbox', { name: /Earlier question/ })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Clear picks' }));
    expect(screen.getByRole('checkbox', { name: /Earlier question/ })).not.toBeChecked();
    expect(location.search).toBe('');
    expect(location.navType).toBe('REPLACE');
    expect(screen.queryByRole('button', { name: 'Clear picks' })).toBeNull();
  });
});
