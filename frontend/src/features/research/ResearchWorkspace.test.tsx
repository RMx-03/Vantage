import { useEffect } from 'react';
import { formatUtcDate } from './dateFormatters';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ResearchWorkspace from './ResearchWorkspace';
import { AuthProvider } from '../../context/AuthContext';
import * as api from '../../api/researchRuns';
import { historicalRun, informationalRun, informationalRunV3 } from '../../test/fixtures';
import { msReviewRunV3, msRunning, msftInformationalRunV3 } from '../../test/fixtures';

import { renderWithRouter } from '../../test/renderWithRouter';
import { mockViewport } from '../../test/mockViewport';
import { toSymbols } from '../../test/symbols';
import { Link, MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { readSession, writeSession } from '../../lib/sessionState';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return {
    ...actual,
    useNavigate: () => {
      const realNavigate = actual.useNavigate();
      return (to: unknown, options?: unknown) => {
        if (options !== undefined) {
          mockNavigate(to, options);
        } else {
          mockNavigate(to);
        }
        return (realNavigate as (t: unknown, o?: unknown) => void)(to, options);
      };
    },
  };
});

import { mockSignedIn } from '../../test/authHelpers';
import { useAuth } from '../../context/AuthContext';

const authMock = vi.hoisted(() => ({
  user: null as { id: string; email: string } | null,
  signOut: vi.fn(),
  // Bumped by a test to model a sign-out and back in; the provider bumps it on every owner change.
  epoch: 0,
  // When true, useAuth resolves through the real AuthProvider instead of the
  // stub, so one test can exercise the provider/workspace seam end to end.
  useRealProvider: false,
}));
vi.mock('../../context/AuthContext', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../context/AuthContext')>();
  return {
    ...actual,
    useAuth: () =>
      authMock.useRealProvider
        ? actual.useAuth()
        : {
            user: authMock.user,
            signOut: authMock.signOut,
            sessionEpoch: () => authMock.epoch,
          },
  };
});

let switchWorkspaceOwner: ((id: string) => Promise<void>) | null = null;
function WorkspaceAuthBridge() {
  const { refreshUser } = useAuth();
  useEffect(() => {
    switchWorkspaceOwner = async (id: string) => {
      mockSignedIn({ id, email: `${id}@example.com`, email_verified: true });
      await refreshUser();
    };
  }, [refreshUser]);
  return null;
}

import type { ResearchRun, SafeError } from '../../types/research';

vi.mock('../../api/researchRuns', () => {
  class ApiError extends Error {
    status: number;
    error: SafeError;
    constructor(status: number, error: SafeError) {
      super(error?.message || 'Error');
      this.status = status;
      this.error = error;
    }
  }

  return {
    createResearchRun: vi.fn(),
    listResearchRuns: vi.fn(),
    getResearchRun: vi.fn(),
    listSymbols: vi.fn(),
    ApiError,
  };
});

function renderWorkspace({ route = '/app/research' }: { route?: string; path?: string } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  const tree = () => (
    <QueryClientProvider client={queryClient}>
      <Routes>
        <Route path="/app/research" element={<ResearchWorkspace />} />
        <Route path="/app/research/symbols" element={<ResearchWorkspace />} />
        <Route path="/app/research/companies" element={<ResearchWorkspace />} />
        <Route path="/app/research/companies/:symbol" element={<ResearchWorkspace />} />
        <Route path="/app/research/:runId" element={<ResearchWorkspace />} />
      </Routes>
    </QueryClientProvider>
  );
  const view = renderWithRouter(tree(), { route });
  return { ...view, queryClient, rerenderWorkspace: () => view.rerender(tree()) };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

describe('ResearchWorkspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSignedIn({ id: 'user-a', email: 'test@example.com', email_verified: true });
    authMock.user = { id: 'user-a', email: 'test@example.com' };
    authMock.useRealProvider = false;
    vi.mocked(api.listResearchRuns).mockResolvedValue({
      items: [],
      next_cursor: null,
    });
    vi.mocked(api.getResearchRun).mockResolvedValue(historicalRun);
  });

  it('validates symbol input and triggers research mutation', async () => {
    vi.mocked(api.createResearchRun).mockResolvedValueOnce(informationalRun);
    vi.mocked(api.getResearchRun).mockResolvedValue(informationalRun);

    const { queryClient } = renderWorkspace();

    const input = screen.getByLabelText(/US equity symbol/i);
    const submitBtn = screen.getByRole('button', { name: /Run research/i });

    expect(submitBtn).toBeDisabled();

    await userEvent.type(input, 'aapl');
    expect(submitBtn).toBeEnabled();

    await userEvent.click(submitBtn);

    expect(api.createResearchRun).toHaveBeenCalledWith('AAPL');
    expect(await screen.findByText(informationalRun.summary!)).toBeVisible();
    expect(screen.queryByText(/approved|rejected/i)).not.toBeInTheDocument();
    expect(
      queryClient.getQueryData([
        'research-run',
        'user-a',
        informationalRun.run_id,
      ])
    ).toEqual(informationalRun);
    expect(
      queryClient.getQueryData(['research-run', informationalRun.run_id])
    ).toBeUndefined();
  });

  it.each([
    [401, 'Your session has expired'],
    [503, 'Market data could not be retrieved'],
    [500, 'Research run could not be completed'],
  ])('renders typed API failure %s', async (status, message) => {
    vi.mocked(api.createResearchRun).mockRejectedValueOnce(
      new api.ApiError(status, {
        code: status === 401 ? 'AUTH_REQUIRED' : status === 503 ? 'MARKET_DATA_PROVIDER_FAILED' : 'INTERNAL_ERROR',
        message: status === 401 ? 'Your session has expired.' : status === 503 ? 'Market data could not be retrieved.' : 'Research run could not be completed.',
        retryable: status !== 401,
      })
    );

    renderWorkspace();

    const input = screen.getByLabelText(/US equity symbol/i);
    await userEvent.type(input, 'AAPL');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));

    expect(await screen.findByText(new RegExp(message, 'i'))).toBeVisible();
  });

  it('loads real history and marks the selected run historical', async () => {
    vi.mocked(api.listResearchRuns).mockResolvedValueOnce({
      items: [historicalRun],
      next_cursor: null,
    });

    renderWorkspace();

    await userEvent.click(screen.getByRole('button', { name: /View History/i }));
    const historyLink = await screen.findByRole('link', {
      name: /AAPL.*Jul 31, 2026/i,
    });
    expect(historyLink).toBeVisible();

    await userEvent.click(historyLink);

    expect(await screen.findByText(/historical/i)).toBeVisible();
    expect(await screen.findByText(/original as of/i)).toBeVisible();
  });

  it('provides sign-in again action on 401 failure', async () => {
    vi.mocked(api.createResearchRun).mockRejectedValueOnce(
      new api.ApiError(401, {
        code: 'AUTH_REQUIRED',
        message: 'Your session has expired.',
        retryable: false,
      })
    );

    renderWorkspace();

    const input = screen.getByLabelText(/US equity symbol/i);
    await userEvent.type(input, 'AAPL');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));

    const signinBtn = await screen.findByRole('button', { name: /Sign in again/i });
    expect(signinBtn).toBeVisible();

    await userEvent.click(signinBtn);
    expect(authMock.signOut).toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith('/auth');
  });

  it('offers no retry for a permanently failed run', async () => {
    vi.mocked(api.createResearchRun).mockRejectedValueOnce(
      new api.ApiError(400, {
        code: 'UNSUPPORTED_INSTRUMENT',
        message: 'Only US equities are supported.',
        retryable: false,
      })
    );

    renderWorkspace();
    await userEvent.type(screen.getByLabelText(/US equity symbol/i), 'AAPL');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));

    expect(await screen.findByText(/Only US equities are supported/i)).toBeVisible();
    expect(
      screen.queryByRole('button', { name: /Retry research/i })
    ).not.toBeInTheDocument();
  });

  it('does not show an older result after a newer run fails', async () => {
    vi.mocked(api.createResearchRun)
      .mockResolvedValueOnce(informationalRun)
      .mockRejectedValueOnce(
        new api.ApiError(503, {
          code: 'MARKET_DATA_PROVIDER_FAILED',
          message: 'Market data could not be retrieved.',
          retryable: true,
        })
      );

    renderWorkspace();
    await userEvent.type(screen.getByLabelText(/US equity symbol/i), 'AAPL');
    const runButton = screen.getByRole('button', { name: /Run research/i });
    await userEvent.click(runButton);
    expect(await screen.findByText(informationalRun.summary!)).toBeVisible();

    await userEvent.click(runButton);
    expect(await screen.findByText(/Market data could not be retrieved/i)).toBeVisible();
    expect(screen.queryByText(informationalRun.summary!)).not.toBeInTheDocument();
  });

  it('clears a failed mutation when navigating to a historical run', async () => {
    vi.mocked(api.createResearchRun).mockRejectedValueOnce(
      new api.ApiError(503, {
        code: 'MARKET_DATA_PROVIDER_FAILED',
        message: 'Market data could not be retrieved.',
        retryable: true,
      })
    );
    vi.mocked(api.listResearchRuns).mockResolvedValue({
      items: [historicalRun],
      next_cursor: null,
    });
    vi.mocked(api.getResearchRun).mockResolvedValue(historicalRun);

    renderWorkspace();
    await userEvent.type(screen.getByLabelText(/US equity symbol/i), 'AAPL');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));
    expect(
      await screen.findByText(/Market data could not be retrieved/i)
    ).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: /View History/i }));
    await userEvent.click(
      await screen.findByRole('link', { name: /AAPL.*Jul 31, 2026/i })
    );

    expect(await screen.findByText(/historical/i)).toBeVisible();
    expect(
      screen.queryByText(/Market data could not be retrieved/i)
    ).not.toBeInTheDocument();
  });

  it('keeps history open for pagination and closes it for run selection', async () => {
    vi.mocked(api.listResearchRuns)
      .mockResolvedValueOnce({
        items: [informationalRun],
        next_cursor: 'cursor-123',
      })
      .mockResolvedValueOnce({
        items: [historicalRun],
        next_cursor: null,
      });
    vi.mocked(api.getResearchRun).mockResolvedValue(historicalRun);

    renderWorkspace();
    await userEvent.click(screen.getByRole('button', { name: /View History/i }));
    expect(
      await screen.findByRole('heading', { name: /Research History/i })
    ).toBeVisible();

    await userEvent.click(
      await screen.findByRole('button', { name: /Load more/i })
    );
    expect(
      screen.getByRole('heading', { name: /Research History/i })
    ).toBeVisible();

    const secondPageRun = await screen.findByRole('link', {
      name: /AAPL.*Jul 31, 2026/i,
    });
    await userEvent.click(secondPageRun);

    expect(
      screen.queryByRole('heading', { name: /Research History/i })
    ).not.toBeInTheDocument();
  });

  it('shows correlation IDs and retries the failed symbol', async () => {
    vi.mocked(api.createResearchRun)
      .mockRejectedValueOnce(
        new api.ApiError(503, {
          code: 'MARKET_DATA_PROVIDER_FAILED',
          message: 'Market data could not be retrieved.',
          run_id: 'failed-run-id',
          request_id: 'request-correlation-id',
          retryable: true,
        })
      )
      .mockResolvedValueOnce(informationalRun);

    renderWorkspace();
    await userEvent.type(screen.getByLabelText(/US equity symbol/i), 'AAPL');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));

    expect(await screen.findByText('Run ID: failed-run-id')).toBeVisible();
    expect(screen.getByText('Request ID: request-correlation-id')).toBeVisible();

    const input = screen.getByLabelText(/US equity symbol/i);
    await userEvent.clear(input);
    await userEvent.type(input, 'MSFT');
    await userEvent.click(screen.getByRole('button', { name: /Retry research/i }));

    expect(await screen.findByText(informationalRun.summary!)).toBeVisible();
    expect(api.createResearchRun).toHaveBeenCalledTimes(2);
    expect(api.createResearchRun).toHaveBeenLastCalledWith('AAPL');
  });

  it('announces pending work and prevents duplicate submission', async () => {
    const pendingRun = deferred<typeof informationalRun>();
    vi.mocked(api.createResearchRun).mockReturnValueOnce(pendingRun.promise);

    renderWorkspace();
    const input = screen.getByLabelText(/US equity symbol/i);
    await userEvent.type(input, 'AAPL');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Running research analysis for AAPL');
    expect(screen.getByRole('button', { name: /Run research/i })).toBeDisabled();

    await userEvent.clear(input);
    await userEvent.type(input, 'MSFT');
    expect(status).toHaveTextContent('Running research analysis for AAPL');
    expect(status).not.toHaveTextContent('MSFT');

    pendingRun.resolve(informationalRun);
    expect(await screen.findByText(informationalRun.summary!)).toBeVisible();
  });

  it('renders a safe network error and allows retry', async () => {
    vi.mocked(api.createResearchRun).mockRejectedValueOnce(
      new Error('Network connection unavailable.')
    );

    renderWorkspace();
    await userEvent.type(screen.getByLabelText(/US equity symbol/i), 'AAPL');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));

    expect(await screen.findByText('Network connection unavailable.')).toBeVisible();
    expect(screen.getByRole('button', { name: /Retry research/i })).toBeVisible();
  });

  it('opens and closes owner-scoped history without affecting the workspace', async () => {
    renderWorkspace();
    await userEvent.type(screen.getByLabelText(/US equity symbol/i), 'AA');
    await userEvent.click(screen.getByRole('button', { name: /View History/i }));
    expect(screen.getByRole('heading', { name: /Research History/i })).toBeVisible();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('heading', { name: /Research History/i })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/US equity symbol/i)).toHaveValue('AA');
  });

  it('does not display fabricated latency or node counts', async () => {
    renderWorkspace();
    expect(screen.queryByText(/latency:\s*\d+ms/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/nodes active/i)).not.toBeInTheDocument();
  });

  it('refreshes the signed-in owner history after a completed run', async () => {
    vi.mocked(api.listResearchRuns)
      .mockResolvedValueOnce({ items: [], next_cursor: null })
      .mockResolvedValue({ items: [historicalRun], next_cursor: null });
    vi.mocked(api.createResearchRun).mockResolvedValueOnce(informationalRun);

    const { queryClient } = renderWorkspace();
    await userEvent.click(screen.getByRole('button', { name: /View History/i }));
    expect(await screen.findByText(/no previous research runs/i)).toBeVisible();

    await userEvent.type(screen.getByLabelText(/US equity symbol/i), 'AAPL');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));

    // The run closes the open panel as it lands, so open it again only after that.
    expect(await screen.findByText(informationalRun.summary!)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /View History/i }));
    expect(
      await screen.findByRole('link', { name: /AAPL.*Jul 31, 2026/i })
    ).toBeVisible();
    expect(queryClient.getQueryData(['research-runs', 'user-a'])).toBeDefined();
    expect(queryClient.getQueryData(['research-runs'])).toBeUndefined();
  });

  it('clears the previous owner result when the signed-in user changes', async () => {
    vi.mocked(api.createResearchRun).mockResolvedValueOnce(informationalRun);

    const { rerenderWorkspace } = renderWorkspace();
    await userEvent.type(screen.getByLabelText(/US equity symbol/i), 'AAPL');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));
    expect(await screen.findByText(informationalRun.summary!)).toBeVisible();

    authMock.user = { id: 'user-b', email: 'other@example.com' };
    rerenderWorkspace();

    await waitFor(() =>
      expect(screen.queryByText(informationalRun.summary!)).not.toBeInTheDocument()
    );
    expect(screen.getByText(/Enter a US equity symbol above/i)).toBeVisible();
  });

  it('drops the previous owner workspace state when the real provider switches owner', async () => {
    authMock.useRealProvider = true;
    mockSignedIn({ id: 'user-a', email: 'user-a@example.com', email_verified: true });
    vi.mocked(api.createResearchRun).mockResolvedValueOnce(informationalRun);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    renderWithRouter(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <WorkspaceAuthBridge />
          <Routes>
            <Route path="/app/research" element={<ResearchWorkspace />} />
            <Route path="/app/research/:runId" element={<ResearchWorkspace />} />
          </Routes>
        </AuthProvider>
      </QueryClientProvider>,
      { route: '/app/research' }
    );

    // The provider has hydrated once the owner workspace renders.
    await waitFor(() => {
      expect(screen.getByLabelText(/US equity symbol/i)).toBeVisible();
    });

    const input = screen.getByLabelText(/US equity symbol/i);
    await userEvent.type(input, 'AAPL');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));
    expect(await screen.findByText(informationalRun.summary!)).toBeVisible();

    await act(async () => {
      await switchWorkspaceOwner?.('user-b');
    });

    await waitFor(() =>
      expect(screen.queryByText(informationalRun.summary!)).not.toBeInTheDocument()
    );
    expect(screen.getByText(/Enter a US equity symbol above/i)).toBeVisible();
    expect(screen.getByLabelText(/US equity symbol/i)).toHaveValue('');
  });

  it('drops a pending run result after the real provider switches owner', async () => {
    const pendingRun = deferred<typeof informationalRun>();
    authMock.useRealProvider = true;
    mockSignedIn({ id: 'user-a', email: 'user-a@example.com', email_verified: true });
    vi.mocked(api.createResearchRun).mockReturnValueOnce(pendingRun.promise);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    renderWithRouter(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <WorkspaceAuthBridge />
          <Routes>
            <Route path="/app/research" element={<ResearchWorkspace />} />
            <Route path="/app/research/:runId" element={<ResearchWorkspace />} />
          </Routes>
        </AuthProvider>
      </QueryClientProvider>,
      { route: '/app/research' }
    );

    await waitFor(() => expect(api.listResearchRuns).toHaveBeenCalled());
    const input = screen.getByLabelText(/US equity symbol/i);
    await userEvent.type(input, 'AAPL');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Running research analysis for AAPL'
    );

    mockNavigate.mockClear();
    await act(async () => {
      await switchWorkspaceOwner?.('user-b');
    });

    await waitFor(() =>
      expect(screen.getByLabelText(/US equity symbol/i)).toHaveValue('')
    );
    expect(
      queryClient.getQueryCache().findAll({
        predicate: (query) => query.queryKey.includes('user-a'),
      })
    ).toHaveLength(0);

    await act(async () => {
      pendingRun.resolve(informationalRun);
      await pendingRun.promise;
    });

    expect(
      queryClient.getQueryData([
        'research-run',
        'user-a',
        informationalRun.run_id,
      ])
    ).toBeUndefined();
    expect(
      queryClient.getQueryCache().findAll({
        predicate: (query) => query.queryKey.includes('user-a'),
      })
    ).toHaveLength(0);
    expect(mockNavigate).not.toHaveBeenCalledWith(
      `/app/research/${informationalRun.run_id}`,
      { replace: true }
    );
    expect(screen.queryByText(informationalRun.summary!)).not.toBeInTheDocument();
    expect(screen.getByText(/Enter a US equity symbol above/i)).toBeVisible();
  });

  it('hydrates a run from the url', async () => {
    vi.mocked(api.getResearchRun).mockResolvedValue(informationalRun);

    renderWorkspace({
      route: `/app/research/${informationalRun.run_id}`,
      path: '/app/research/:runId',
    });

    expect(await screen.findByText(informationalRun.summary!)).toBeVisible();
    expect(api.getResearchRun).toHaveBeenCalledWith(informationalRun.run_id);
  });

  it('shows a loading state instead of the empty workspace while a url run loads', async () => {
    const pendingRun = deferred<typeof informationalRun>();
    vi.mocked(api.getResearchRun).mockReturnValueOnce(pendingRun.promise);

    renderWorkspace({
      route: `/app/research/${informationalRun.run_id}`,
      path: '/app/research/:runId',
    });

    expect(screen.getByRole('status')).toHaveTextContent('Loading research run');
    expect(
      screen.queryByText(/Enter a US equity symbol above/i)
    ).not.toBeInTheDocument();

    pendingRun.resolve(informationalRun);
    expect(await screen.findByText(informationalRun.summary!)).toBeVisible();
  });

  it('shows a retryable error instead of the empty workspace when a url run fails', async () => {
    vi.mocked(api.getResearchRun)
      .mockRejectedValueOnce(
        new api.ApiError(500, {
          code: 'INTERNAL_ERROR',
          message: 'Research run could not be loaded.',
          retryable: true,
        })
      )
      .mockResolvedValueOnce(informationalRun);

    renderWorkspace({
      route: `/app/research/${informationalRun.run_id}`,
      path: '/app/research/:runId',
    });

    expect(await screen.findByText('Failed to load research run.')).toBeVisible();
    expect(screen.getByText('Research run could not be loaded.')).toBeVisible();
    expect(
      screen.queryByText(/Enter a US equity symbol above/i)
    ).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Try again/i }));
    expect(await screen.findByText(informationalRun.summary!)).toBeVisible();
  });

  it('marks a url-loaded run as historical', async () => {
    vi.mocked(api.getResearchRun).mockResolvedValue(historicalRun);

    renderWorkspace({
      route: `/app/research/${historicalRun.run_id}`,
      path: '/app/research/:runId',
    });

    expect(await screen.findByText(/historical/i)).toBeVisible();
  });

  it('navigates to the run url after creating one', async () => {
    vi.mocked(api.createResearchRun).mockResolvedValue(informationalRun);

    renderWorkspace({
      route: '/app/research',
      path: '/app/research',
    });

    await userEvent.type(screen.getByLabelText(/US equity symbol/i), 'aapl');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));

    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith(`/app/research/${informationalRun.run_id}`, { replace: false })
    );
  });
});

describe('ResearchWorkspace asynchronous runs', () => {
  const runningRun = () => ({
    ...informationalRun,
    workflow_status: 'running' as const,
    research_status: null,
    summary: null,
    created_at: new Date().toISOString(),
    completed_at: null,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    mockSignedIn({ id: 'user-a', email: 'test@example.com', email_verified: true });
    authMock.user = { id: 'user-a', email: 'test@example.com' };
    authMock.useRealProvider = false;
    vi.mocked(api.listResearchRuns).mockResolvedValue({ items: [], next_cursor: null });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it('polls a running run until it succeeds', async () => {
    vi.mocked(api.createResearchRun).mockResolvedValue(runningRun());
    vi.mocked(api.getResearchRun)
      .mockResolvedValueOnce(runningRun())
      .mockResolvedValue(informationalRun);

    renderWorkspace();
    fireEvent.change(screen.getByLabelText(/US equity symbol/i), {
      target: { value: 'AAPL' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Run research/i }));
    await advance(0);

    expect(screen.getByRole('status')).toHaveTextContent(/Running research analysis for AAPL/);
    expect(screen.queryByText(informationalRun.summary!)).not.toBeInTheDocument();

    await advance(2000);
    expect(screen.getByText(informationalRun.summary!)).toBeVisible();
    expect(vi.mocked(api.getResearchRun).mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('resumes polling when a running run is opened by URL', async () => {
    vi.mocked(api.getResearchRun)
      .mockResolvedValueOnce(runningRun())
      .mockResolvedValue(informationalRun);

    renderWorkspace({ route: `/app/research/${informationalRun.run_id}` });
    await advance(0);
    expect(screen.getByRole('status')).toHaveTextContent(/Running research analysis/);

    await advance(1500);
    expect(screen.getByText(informationalRun.summary!)).toBeVisible();
    expect(api.createResearchRun).not.toHaveBeenCalled();
  });

  it('shows the slow-run notice after polling is exhausted', async () => {
    vi.mocked(api.getResearchRun).mockResolvedValue(runningRun());

    renderWorkspace({ route: `/app/research/${informationalRun.run_id}` });
    await advance(155_000);

    expect(screen.getByText(/This run is taking longer than expected/)).toBeVisible();
    const before = vi.mocked(api.getResearchRun).mock.calls.length;
    await advance(10_000);
    expect(vi.mocked(api.getResearchRun).mock.calls.length).toBe(before);

    fireEvent.click(screen.getByRole('button', { name: /Check again/i }));
    await advance(0);
    expect(vi.mocked(api.getResearchRun).mock.calls.length).toBe(before + 1);
  });

  it('stops polling when the workspace unmounts', async () => {
    vi.mocked(api.getResearchRun).mockResolvedValue(runningRun());

    const view = renderWorkspace({ route: `/app/research/${informationalRun.run_id}` });
    await advance(3000);
    view.unmount();
    const before = vi.mocked(api.getResearchRun).mock.calls.length;
    await advance(10_000);
    expect(vi.mocked(api.getResearchRun).mock.calls.length).toBe(before);
  });

  it('refreshes history once when a polled run finishes', async () => {
    vi.mocked(api.getResearchRun)
      .mockResolvedValueOnce(runningRun())
      .mockResolvedValue(informationalRun);

    const { queryClient } = renderWorkspace({
      route: `/app/research/${informationalRun.run_id}`,
    });
    await advance(0);
    const spy = vi.spyOn(queryClient, 'invalidateQueries');
    spy.mockClear();

    await advance(1000);
    await advance(5000);
    const historyCalls = spy.mock.calls.filter(
      ([filter]) =>
        JSON.stringify((filter as { queryKey?: unknown })?.queryKey) ===
        JSON.stringify(['research-runs', 'user-a'])
    );
    expect(historyCalls).toHaveLength(1);
  });

  it('renders a terminal run from an older backend and does not poll it', async () => {
    vi.mocked(api.createResearchRun).mockResolvedValue(informationalRun);
    vi.mocked(api.getResearchRun).mockResolvedValue(informationalRun);

    renderWorkspace();
    fireEvent.change(screen.getByLabelText(/US equity symbol/i), {
      target: { value: 'AAPL' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Run research/i }));
    await advance(0);
    expect(screen.getByText(informationalRun.summary!)).toBeVisible();

    // At most the single standard mount fetch; polling must add nothing.
    const afterMount = vi.mocked(api.getResearchRun).mock.calls.length;
    expect(afterMount).toBeLessThanOrEqual(1);
    await advance(3500);
    expect(vi.mocked(api.getResearchRun).mock.calls.length).toBe(afterMount);
    expect(screen.getByText(informationalRun.summary!)).toBeVisible();
  });

  it('keeps the running panel when a poll fails, then shows the result', async () => {
    vi.mocked(api.getResearchRun)
      .mockResolvedValueOnce(runningRun())
      .mockRejectedValueOnce(new Error('connection reset'))
      .mockResolvedValue(informationalRun);

    renderWorkspace({ route: `/app/research/${informationalRun.run_id}` });
    await advance(0);
    expect(screen.getByRole('status')).toHaveTextContent(/Running research analysis/);

    await advance(1000);
    await advance(50);
    expect(vi.mocked(api.getResearchRun).mock.calls.length).toBe(2);
    expect(screen.queryByText(/Failed to load research run/)).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/Running research analysis/);

    await advance(1500);
    expect(screen.getByText(informationalRun.summary!)).toBeVisible();
    expect(screen.queryByText(/Failed to load research run/)).not.toBeInTheDocument();
  });
});

describe('ResearchWorkspace report modes flag', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSignedIn({ id: 'user-a', email: 'test@example.com', email_verified: true });
    authMock.user = { id: 'user-a', email: 'test@example.com' };
    authMock.useRealProvider = false;
    vi.mocked(api.listResearchRuns).mockResolvedValue({ items: [msftInformationalRunV3], next_cursor: null });
    vi.mocked(api.listSymbols).mockResolvedValue(toSymbols([msftInformationalRunV3]));
    vi.mocked(api.getResearchRun).mockResolvedValue(msReviewRunV3);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const openRun = () => renderWorkspace({ route: `/app/research/${msReviewRunV3.run_id}` });

  it('renders today’s ResearchResult while the flag is off', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'false');
    openRun();
    expect(await screen.findByRole('heading', { name: 'Run details' })).toBeInTheDocument();
    expect(screen.getByText('End-of-day equity research')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Receipt/ })).not.toBeInTheDocument();
  });

  it('renders the workspace bar and the stacked report for an open run while the flag is on', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    openRun();
    expect(await screen.findByRole('region', { name: 'Why “Review”?' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Metrics' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Receipt/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Ticker or company')).toBeInTheDocument();
    expect(screen.queryByText('End-of-day equity research')).not.toBeInTheDocument();
    // Run details moved into the Receipt drawer.
    expect(screen.queryByRole('heading', { name: 'Run details' })).not.toBeInTheDocument();
  });

  it('shows the search bar over the user’s own symbols while the flag is on and no run is open', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    renderWorkspace();
    expect(screen.getByLabelText('Ticker or company')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'MSFT' })).toBeInTheDocument();
    expect(screen.queryByText('End-of-day equity research')).not.toBeInTheDocument();
  });

  it('keeps the same search input, with its focus and text, when a run opens', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    const created = deferred<ResearchRun>();
    vi.mocked(api.createResearchRun).mockReturnValueOnce(created.promise);
    renderWorkspace();
    await screen.findByRole('link', { name: 'MSFT' });
    const input = screen.getByLabelText('Ticker or company');
    await userEvent.type(input, 'MS{Enter}');
    // The status takes the table's place, and it is the only one speaking.
    expect(screen.getByRole('status')).toHaveTextContent('Running research analysis for MS');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    await act(async () => created.resolve(msReviewRunV3));
    await screen.findByRole('heading', { level: 1, name: 'MS' });
    expect(screen.getByLabelText('Ticker or company')).toBe(input);
    expect(input).toHaveFocus();
    expect(input).toHaveValue('MS');
  });

  it('keeps the symbols on screen under a run that could not be started', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    vi.mocked(api.createResearchRun).mockRejectedValueOnce(new Error('connection reset'));
    renderWorkspace();
    await screen.findByRole('link', { name: 'MSFT' });
    await userEvent.type(screen.getByLabelText('Ticker or company'), 'MS{Enter}');
    expect(await screen.findByText('Failed to complete research run')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'MSFT' })).toBeInTheDocument();
  });

  it('opens a symbol’s run from its row and keeps keyboard focus on the page', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    vi.mocked(api.getResearchRun).mockResolvedValue(msftInformationalRunV3);
    renderWorkspace();
    await userEvent.click(await screen.findByRole('link', { name: 'MSFT' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'MSFT' })).toBeInTheDocument();
    expect(document.body).not.toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Back' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('link', { name: 'Research' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('link', { name: 'MSFT' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('link', { name: 'New research' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByLabelText('Ticker or company')).toHaveFocus();
  });

  it('shows where the user is, and the path leads back to the symbols with the keyboard on the page', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    openRun();
    const path = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(path).getByText('Run')).toHaveAttribute('aria-current', 'page');
    await waitFor(() => expect(path).toHaveTextContent(`Research›MS · ${formatUtcDate(msReviewRunV3.as_of!)}`));
    await userEvent.click(within(path).getByRole('link', { name: 'Research' }));
    expect(await screen.findByRole('heading', { name: 'Your symbols' })).toBeInTheDocument();
    expect(within(path).queryByRole('link')).toBeNull();
    expect(within(path).getByText('Research')).toHaveAttribute('aria-current', 'page');
    expect(document.body).not.toHaveFocus();
  });

  it('offers New research on every page: an empty search with the keyboard in it, and the run one Back away', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    openRun();
    const input = screen.getByLabelText('Ticker or company');
    await screen.findByRole('region', { name: 'Metrics' });
    await userEvent.type(input, 'AA');
    await userEvent.click(screen.getByRole('link', { name: 'New research' }));
    expect(await screen.findByRole('heading', { name: 'Your symbols' })).toBeInTheDocument();
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();

    // On the home page it does the same, in place.
    await userEvent.type(input, 'BB');
    await userEvent.click(screen.getByRole('link', { name: 'New research' }));
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
    expect(api.createResearchRun).not.toHaveBeenCalled();
  });

  it('takes Back to the page above when the run was opened directly, with the keyboard on the page', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    openRun();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('heading', { name: 'Your symbols' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    expect(document.body).not.toHaveFocus();
  });

  it('leads from the symbol in a report’s path to the company, and from there to a run', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    vi.mocked(api.listSymbols).mockResolvedValue(toSymbols([msReviewRunV3]));
    openRun();
    const path = screen.getByRole('navigation', { name: 'Breadcrumb' });
    await userEvent.click(await within(path).findByRole('link', { name: 'MS' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'MS' })).toBeInTheDocument();
    expect(path).toHaveTextContent('Research›Companies›MS');
    expect(document.body).not.toHaveFocus();
    // The page has its own Run research, so the search bar steps aside.
    expect(screen.queryByLabelText('Ticker or company')).toBeNull();
    expect(screen.getByRole('link', { name: /review/ })).toHaveAttribute('href', `/app/research/${msReviewRunV3.run_id}`);

    vi.mocked(api.createResearchRun).mockRejectedValueOnce(new Error('connection reset'));
    await userEvent.click(screen.getByRole('button', { name: 'Run research' }));
    expect(await screen.findByText('Failed to complete research run')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Price' })).toBeInTheDocument();

    vi.mocked(api.createResearchRun).mockResolvedValueOnce(msftInformationalRunV3);
    vi.mocked(api.getResearchRun).mockResolvedValue(msftInformationalRunV3);
    await userEvent.click(screen.getByRole('button', { name: 'Run research' }));
    expect(api.createResearchRun).toHaveBeenLastCalledWith('MS');
    expect(await screen.findByRole('region', { name: 'Metrics' })).toBeInTheDocument();
  });

  it('opens a company by its address in any case, and refuses one that is no ticker', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    writeSession('last-research-path', 'user-a', `/app/research/${msReviewRunV3.run_id}`);
    const { unmount } = renderWorkspace({ route: '/app/research/companies/nvda' });
    expect(await screen.findByText('You have not researched NVDA yet')).toBeInTheDocument();
    expect(api.getResearchRun).not.toHaveBeenCalled();
    unmount();
    renderWorkspace({ route: '/app/research/companies/not-a-ticker' });
    expect(screen.getByText('This address does not hold a US ticker.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Run research' })).toBeNull();
  });

  it('fills and focuses the search from an example symbol, without starting a run', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    vi.mocked(api.listSymbols).mockResolvedValue([]);
    renderWorkspace();
    await userEvent.click(await screen.findByRole('button', { name: 'NVDA' }));
    expect(screen.getByLabelText('Ticker or company')).toHaveValue('NVDA');
    expect(screen.getByLabelText('Ticker or company')).toHaveFocus();
    expect(api.createResearchRun).not.toHaveBeenCalled();
  });

  it('refreshes the symbols until a running run finishes', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    vi.useFakeTimers();
    try {
      vi.mocked(api.listSymbols)
        .mockResolvedValueOnce(toSymbols([msRunning]))
        .mockResolvedValue(toSymbols([msReviewRunV3]));
      renderWorkspace();
      await act(async () => void (await vi.advanceTimersByTimeAsync(50)));
      expect(screen.getByRole('row', { name: /MS/ })).toHaveTextContent('running');
      await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
      expect(screen.getByRole('row', { name: /MS/ })).toHaveTextContent('review');
      await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
      expect(api.listSymbols).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('announces that a run it saw running has finished, and says nothing about one already finished', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    vi.useFakeTimers();
    try {
      vi.mocked(api.getResearchRun).mockResolvedValueOnce(msRunning).mockResolvedValue(msReviewRunV3);
      const { unmount } = renderWorkspace({ route: `/app/research/${msRunning.run_id}` });
      const said = () => screen.getByTestId('run-finished');
      await act(async () => void (await vi.advanceTimersByTimeAsync(50)));
      expect(said()).toBeEmptyDOMElement();
      expect(said()).toHaveAttribute('aria-live', 'polite');
      await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
      expect(said()).toHaveTextContent('Research on MS has finished: review.');
      unmount();

      openRun();
      await act(async () => void (await vi.advanceTimersByTimeAsync(50)));
      expect(said()).toBeEmptyDOMElement();
    } finally {
      vi.useRealTimers();
    }
  });

  it('marks a run opened from the route as historical', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    openRun();
    expect(await screen.findByText('Historical run result')).toBeInTheDocument();
  });

  it('wires the workspace bar to the same submit, Run again and history handlers', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    vi.mocked(api.createResearchRun).mockResolvedValueOnce(msftInformationalRunV3);
    openRun();
    await screen.findByRole('region', { name: 'Metrics' });

    // Run again only fills the box; the user still starts the run.
    await userEvent.click(screen.getByRole('button', { name: 'Run again' }));
    expect(screen.getByLabelText('Ticker or company')).toHaveValue('MS');
    expect(screen.getByLabelText('Ticker or company')).toHaveFocus();
    expect(api.createResearchRun).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'View History' }));
    expect(screen.getByRole('dialog', { name: 'Research History' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close research history' }));

    vi.mocked(api.getResearchRun).mockResolvedValue(msftInformationalRunV3);
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));
    expect(api.createResearchRun).toHaveBeenCalledWith('MS');
    expect(await screen.findByRole('heading', { level: 1, name: 'MSFT' })).toBeInTheDocument();
    expect(screen.queryByText('Historical run result')).not.toBeInTheDocument();
  });

  it('expands one list over the other, switches between them, and brings both back', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    vi.mocked(api.listSymbols).mockResolvedValue(
      toSymbols(Array.from({ length: 30 }, (_, i) => ({ ...msftInformationalRunV3, symbol: `S${i}`, run_id: `r${i}` }))),
    );
    renderWorkspace();
    const input = screen.getByLabelText('Ticker or company');
    expect(await screen.findAllByRole('rowheader')).toHaveLength(30);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Filter your symbols' }), 's2');
    expect(screen.getAllByRole('rowheader')).toHaveLength(11);

    await userEvent.click(screen.getByRole('link', { name: 'Expand Your symbols' }));
    expect(screen.getByLabelText('Ticker or company')).toBe(input);
    expect(screen.getByRole('searchbox', { name: 'Filter your symbols' })).toHaveValue('s2');
    expect(screen.getAllByRole('rowheader')).toHaveLength(11);
    expect(screen.queryByRole('searchbox', { name: 'Filter companies' })).toBeNull();
    // The same button brings both back, so it keeps the focus.
    expect(screen.getByRole('link', { name: 'Show both lists' })).toHaveFocus();
    const path = () => screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(path()).getByText('Your symbols')).toHaveAttribute('aria-current', 'page');

    await userEvent.click(screen.getByRole('link', { name: 'Expand US-listed companies' }));
    expect(within(path()).getByText('US-listed companies')).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('searchbox', { name: 'Filter your symbols' })).toBeNull();
    expect(screen.getByRole('searchbox', { name: 'Filter companies' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('link', { name: 'Show both lists' }));
    expect(screen.getByRole('searchbox', { name: 'Filter your symbols' })).toHaveValue('s2');
    expect(screen.getByRole('searchbox', { name: 'Filter companies' })).toBeInTheDocument();
    expect(within(path()).queryByRole('link', { name: 'Research' })).toBeNull();
  });

  it.each([
    ['symbols', 'Filter your symbols'],
    ['companies', 'Filter companies'],
  ])('opens %s at full size by its address, even after a run was left open in this tab', async (list, filter) => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    writeSession('last-research-path', 'user-a', `/app/research/${msReviewRunV3.run_id}`);
    renderWorkspace({ route: `/app/research/${list}` });
    if (list === 'symbols') expect(await screen.findByRole('link', { name: 'MSFT' })).toBeInTheDocument();
    expect(screen.getAllByRole('searchbox').map((box) => box.getAttribute('aria-label'))).toEqual([filter]);
    expect(api.getResearchRun).not.toHaveBeenCalled();
  });

  it('opens a saved run from the search box, without starting one', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    openRun();
    await screen.findByRole('region', { name: 'Metrics' });
    vi.mocked(api.getResearchRun).mockResolvedValue(msftInformationalRunV3);
    await userEvent.type(screen.getByLabelText('Ticker or company'), 'msf');
    await userEvent.click(await screen.findByRole('option', { name: /MSFT/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'MSFT' })).toBeInTheDocument();
    expect(screen.getByLabelText('Ticker or company')).toHaveValue('');
    expect(api.createResearchRun).not.toHaveBeenCalled();
  });

  it('offers no Run again while the run is still running', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    vi.mocked(api.getResearchRun).mockResolvedValue(msRunning);
    openRun();
    expect(await screen.findByRole('button', { name: 'Receipt' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Run again' })).toBeNull();
  });

  it('returns focus to View History after opening another run from the drawer', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    openRun();
    await screen.findByRole('region', { name: 'Metrics' });

    vi.mocked(api.getResearchRun).mockResolvedValue(msftInformationalRunV3);
    await userEvent.click(screen.getByRole('button', { name: 'View History' }));
    await userEvent.click(await screen.findByRole('link', { name: /MSFT/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'MSFT' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View History' })).toHaveFocus();
  });

  it('never renders the symbols while a run opened by id loads', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    const pending = deferred<typeof msReviewRunV3>();
    vi.mocked(api.getResearchRun).mockReturnValue(pending.promise);
    openRun();
    expect(screen.queryByText('End-of-day equity research')).not.toBeInTheDocument();
    expect(await screen.findByLabelText('Ticker or company')).toBeInTheDocument();
    expect(screen.getByText('Loading research run...')).toBeInTheDocument();
    expect(screen.queryByText('End-of-day equity research')).not.toBeInTheDocument();

    await act(async () => pending.resolve(msReviewRunV3));
    expect(await screen.findByRole('region', { name: 'Metrics' })).toBeInTheDocument();
    expect(screen.queryByText('End-of-day equity research')).not.toBeInTheDocument();
  });

  it('shows a load failure inside the flagged workspace and retries it', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    vi.mocked(api.getResearchRun).mockRejectedValue(new Error('connection reset'));
    openRun();
    expect(await screen.findByText('Failed to load research run.')).toBeInTheDocument();
    expect(screen.getByText('connection reset')).toBeInTheDocument();
    expect(screen.getByLabelText('Ticker or company')).toBeInTheDocument();
    expect(screen.queryByText('End-of-day equity research')).not.toBeInTheDocument();

    vi.mocked(api.getResearchRun).mockResolvedValue(msReviewRunV3);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('region', { name: 'Metrics' })).toBeInTheDocument();
  });

  it('keeps the session mode across runs and remounts in this tab; a new tab reads the saved one', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    mockViewport(1440, 900);
    localStorage.setItem('vantage:display', JSON.stringify({ direction: 'greenred', mode: 'C' }));
    vi.mocked(api.getResearchRun).mockImplementation(async (id: string) =>
      id === msftInformationalRunV3.run_id ? msftInformationalRunV3 : msReviewRunV3,
    );
    const pressedMode = () =>
      within(screen.getByRole('group', { name: 'Report mode' })).getByRole('button', { pressed: true });
    try {
      const view = openRun();
      await screen.findByRole('heading', { level: 1, name: 'MS' });
      expect(pressedMode()).toHaveAccessibleName('Snapshot sheet');
      await userEvent.click(screen.getByRole('button', { name: 'Quadrants' }));
      expect(pressedMode()).toHaveAccessibleName('Quadrants');

      await userEvent.click(screen.getByRole('button', { name: 'View History' }));
      await userEvent.click(await screen.findByRole('link', { name: /MSFT/ }));
      await screen.findByRole('heading', { level: 1, name: 'MSFT' });
      expect(pressedMode()).toHaveAccessibleName('Quadrants');
      expect(screen.getByRole('tablist', { name: 'Reasons and interpretation' })).toBeInTheDocument();
      expect(JSON.parse(localStorage.getItem('vantage:display')!).mode).toBe('C');

      view.unmount();
      const again = openRun();
      await screen.findByRole('heading', { level: 1, name: 'MS' });
      expect(pressedMode()).toHaveAccessibleName('Quadrants');

      again.unmount();
      sessionStorage.clear(); // a new tab
      openRun();
      await screen.findByRole('heading', { level: 1, name: 'MS' });
      expect(pressedMode()).toHaveAccessibleName('Snapshot sheet');
    } finally {
      vi.unstubAllGlobals();
      localStorage.clear();
    }
  });

  it('returns focus to View History when a run opens from the drawer over the symbols', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    vi.mocked(api.getResearchRun).mockResolvedValue(msftInformationalRunV3);
    renderWorkspace();
    await userEvent.click(screen.getByRole('button', { name: 'View History' }));
    const drawer = await screen.findByRole('dialog', { name: 'Research History' });
    await userEvent.click(await within(drawer).findByRole('link', { name: /MSFT/ }));
    await screen.findByRole('heading', { level: 1, name: 'MSFT' });
    expect(screen.getByRole('button', { name: 'View History' })).toHaveFocus();
  });

  it('leaves focus alone when a run is opened directly by its address', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    openRun();
    await screen.findByRole('heading', { level: 1, name: 'MS' });
    expect(screen.getByLabelText('Ticker or company')).not.toHaveFocus();
  });

  it('shows one status region while a new run starts from a running one', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    vi.mocked(api.getResearchRun).mockResolvedValue(msRunning);
    const created = deferred<ResearchRun>();
    vi.mocked(api.createResearchRun).mockReturnValueOnce(created.promise);
    renderWorkspace({ route: `/app/research/${msRunning.run_id}` });
    await screen.findByText('Running research analysis for MS…');

    await userEvent.type(screen.getByLabelText('Ticker or company'), 'MSFT');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent('Running research analysis for MSFT');

    vi.mocked(api.getResearchRun).mockResolvedValue(msftInformationalRunV3);
    await act(async () => created.resolve(msftInformationalRunV3));
    expect(await screen.findByRole('heading', { level: 1, name: 'MSFT' })).toBeInTheDocument();
  });

  it('keeps the per-second elapsed count out of the running announcement', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    vi.mocked(api.getResearchRun).mockResolvedValue(msRunning);
    openRun();
    await screen.findByText('Running research analysis for MS…');
    expect(screen.getByText(/s elapsed$/)).toHaveAttribute('aria-hidden', 'true');
  });

  it('keeps the running panel for a running run while the flag is on', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    vi.mocked(api.getResearchRun).mockResolvedValue(msRunning);
    openRun();
    expect(await screen.findByText('Running research analysis for MS…')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'MS' })).toBeInTheDocument();
  });
});

describe('ResearchWorkspace across in-app navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSignedIn({ id: 'user-a', email: 'test@example.com', email_verified: true });
    authMock.user = { id: 'user-a', email: 'test@example.com' };
    authMock.useRealProvider = false;
    vi.mocked(api.listResearchRuns).mockResolvedValue({ items: [], next_cursor: null });
    vi.mocked(api.getResearchRun).mockResolvedValue(informationalRun);
  });

  function BackButton() {
    const navigate = useNavigate();
    return (
      <button type="button" onClick={() => navigate(-1)}>
        Browser back
      </button>
    );
  }

  // The sidebar's Research link targets /app/research; the open run must survive a trip away.
  function renderApp(route: string) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = renderWithRouter(
      <QueryClientProvider client={queryClient}>
        <nav>
          <Link to="/app/research">Sidebar Research</Link>
          <Link to="/app/workbench">Workbench</Link>
          <BackButton />
        </nav>
        <Routes>
          <Route path="/app/research" element={<ResearchWorkspace />} />
          <Route path="/app/research/:runId" element={<ResearchWorkspace />} />
          <Route path="/app/workbench" element={<p>Workbench page</p>} />
        </Routes>
      </QueryClientProvider>,
      { route }
    );
    return { ...view, queryClient };
  }

  it('returns to the open run after visiting another page', async () => {
    renderApp(`/app/research/${informationalRun.run_id}`);
    expect(await screen.findByText(informationalRun.summary!)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('link', { name: 'Workbench' }));
    expect(await screen.findByText('Workbench page')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('link', { name: 'Sidebar Research' }));
    expect(await screen.findByText(informationalRun.summary!)).toBeInTheDocument();
    expect(screen.queryByText(/Enter a US equity symbol above/i)).not.toBeInTheDocument();
  });

  it('leaves the open run for home when Research is clicked, one Back step away', async () => {
    renderApp(`/app/research/${informationalRun.run_id}`);
    expect(await screen.findByText(informationalRun.summary!)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Sidebar Research' }));
    expect(await screen.findByText(/Enter a US equity symbol above/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(await screen.findByText(informationalRun.summary!)).toBeInTheDocument();
  });

  it('returns Back to home from a run started there', async () => {
    vi.mocked(api.createResearchRun).mockResolvedValueOnce(informationalRun);
    renderApp('/app/research');
    await userEvent.type(screen.getByLabelText(/US equity symbol/i), 'AAPL');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));
    expect(await screen.findByText(informationalRun.summary!)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(await screen.findByText(/Enter a US equity symbol above/i)).toBeInTheDocument();
  });

  it('does not mark a run created in this tab as historical after leaving it', async () => {
    vi.mocked(api.createResearchRun).mockResolvedValueOnce(informationalRun);
    renderApp('/app/research');
    await userEvent.type(screen.getByLabelText(/US equity symbol/i), 'AAPL');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));
    expect(await screen.findByText(informationalRun.summary!)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('link', { name: 'Workbench' }));
    await userEvent.click(screen.getByRole('link', { name: 'Sidebar Research' }));
    expect(await screen.findByText(informationalRun.summary!)).toBeInTheDocument();
    expect(screen.queryByText('Historical run result')).not.toBeInTheDocument();
  });

  it('steps Back to the previous run after creating a new one', async () => {
    const runs: Record<string, ResearchRun> = {
      [informationalRun.run_id]: informationalRun,
      [informationalRunV3.run_id]: informationalRunV3,
    };
    vi.mocked(api.getResearchRun).mockImplementation(async (id) => runs[id]);
    vi.mocked(api.createResearchRun).mockResolvedValueOnce(informationalRunV3);
    renderApp(`/app/research/${informationalRun.run_id}`);
    expect(await screen.findByText(informationalRun.summary!)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/US equity symbol/i), 'MSFT');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));
    expect(await screen.findByText(informationalRunV3.summary!)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(await screen.findByText(informationalRun.summary!)).toBeInTheDocument();
  });

  it('keeps a run whose creation finishes after the page was left', async () => {
    const created = deferred<ResearchRun>();
    vi.mocked(api.createResearchRun).mockReturnValueOnce(created.promise);
    const { queryClient } = renderApp('/app/research');
    await userEvent.type(screen.getByLabelText(/US equity symbol/i), 'AAPL');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));
    await userEvent.click(screen.getByRole('link', { name: 'Workbench' }));

    await act(async () => created.resolve(informationalRun));
    // Still on the page the user chose; the run is kept and History is due a refresh.
    expect(screen.getByText('Workbench page')).toBeInTheDocument();
    expect(queryClient.getQueryData(['research-run', 'user-a', informationalRun.run_id])).toEqual(
      informationalRun
    );
    expect(queryClient.getQueryState(['research-runs', 'user-a'])?.isInvalidated).toBe(true);

    // Research returns to the page that was left, home, and does not jump to the run.
    await userEvent.click(screen.getByRole('link', { name: 'Sidebar Research' }));
    expect(await screen.findByText(/Enter a US equity symbol above/i)).toBeInTheDocument();
  });

  it('refreshes History when a run left running has finished on return', async () => {
    vi.mocked(api.getResearchRun).mockResolvedValue(msRunning);
    renderApp(`/app/research/${msRunning.run_id}`);
    expect(await screen.findByText('Running research analysis for MS…')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Workbench' }));

    // History is fresh (fetched under 30 s ago), so only the finished run can refresh it.
    vi.mocked(api.getResearchRun).mockResolvedValue(msReviewRunV3);
    const before = vi.mocked(api.listResearchRuns).mock.calls.length;
    await userEvent.click(screen.getByRole('link', { name: 'Sidebar Research' }));
    await waitFor(() =>
      expect(vi.mocked(api.listResearchRuns).mock.calls.length).toBeGreaterThan(before)
    );
  });

  it('stays home, with the symbols on screen, when a run started on another page lands', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    vi.mocked(api.getResearchRun).mockResolvedValue(msReviewRunV3);
    vi.mocked(api.listSymbols).mockResolvedValue(toSymbols([msReviewRunV3]));
    const created = deferred<ResearchRun>();
    vi.mocked(api.createResearchRun).mockReturnValueOnce(created.promise);
    renderApp(`/app/research/${msReviewRunV3.run_id}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'MS' })).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Ticker or company'), 'MSFT');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));
    await userEvent.click(screen.getByRole('link', { name: 'Sidebar Research' }));
    expect(screen.getByText(/Running research analysis for MSFT/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Your symbols' })).toBeInTheDocument();

    vi.mocked(api.listSymbols).mockResolvedValue(toSymbols([msftInformationalRunV3, msReviewRunV3]));
    await act(async () => created.resolve(msftInformationalRunV3));
    expect(await screen.findByRole('link', { name: 'MSFT' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Your symbols' })).toBeInTheDocument();
    vi.unstubAllEnvs();
  });

  it('opens a run started on another page on the legacy report, which has no symbols to show it', async () => {
    const created = deferred<ResearchRun>();
    vi.mocked(api.createResearchRun).mockReturnValueOnce(created.promise);
    renderApp(`/app/research/${informationalRun.run_id}`);
    expect(await screen.findByText(informationalRun.summary!)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/US equity symbol/i), 'MSFT');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));
    await userEvent.click(screen.getByRole('link', { name: 'Sidebar Research' }));

    vi.mocked(api.getResearchRun).mockResolvedValue(informationalRunV3);
    await act(async () => created.resolve(informationalRunV3));
    expect(await screen.findByText(informationalRunV3.summary!)).toBeInTheDocument();
  });

  it('does not pull the user off the search page when an earlier run lands', async () => {
    const runs: Record<string, ResearchRun> = {
      [informationalRun.run_id]: informationalRun,
      [informationalRunV3.run_id]: informationalRunV3,
    };
    vi.mocked(api.getResearchRun).mockImplementation(async (id) => runs[id]);
    const first = deferred<ResearchRun>();
    const second = deferred<ResearchRun>();
    vi.mocked(api.createResearchRun)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    renderApp('/app/research');
    await userEvent.type(screen.getByLabelText(/US equity symbol/i), 'AAPL');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));
    await userEvent.click(screen.getByRole('link', { name: 'Workbench' }));
    await userEvent.click(screen.getByRole('link', { name: 'Sidebar Research' }));

    await userEvent.type(await screen.findByLabelText(/US equity symbol/i), 'MSFT');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));
    await act(async () => first.resolve(informationalRun));
    expect(screen.getByText(/Running research analysis for MSFT/)).toBeInTheDocument();
    expect(screen.queryByText(informationalRun.summary!)).not.toBeInTheDocument();

    await act(async () => second.resolve(informationalRunV3));
    expect(await screen.findByText(informationalRunV3.summary!)).toBeInTheDocument();
  });

  it('drops a run that lands after a sign-out and back in as the same owner', async () => {
    const created = deferred<ResearchRun>();
    vi.mocked(api.createResearchRun).mockReturnValueOnce(created.promise);
    const { queryClient } = renderApp('/app/research');
    await userEvent.type(screen.getByLabelText(/US equity symbol/i), 'AAPL');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));

    authMock.epoch += 2;
    await act(async () => created.resolve(informationalRun));
    expect(queryClient.getQueryData(['research-run', 'user-a', informationalRun.run_id])).toBeUndefined();
    expect(readSession('created-runs', 'user-a')).toBeUndefined();
    expect(readSession('last-research-path', 'user-a')).toBeUndefined();
    expect(mockNavigate).not.toHaveBeenCalledWith(`/app/research/${informationalRun.run_id}`, expect.anything());
  });

  it('ignores a run another owner opened in this tab', async () => {
    writeSession('last-research-path', 'user-b', '/app/research/run-of-user-b');
    renderApp('/app/research');
    expect(await screen.findByText(/Enter a US equity symbol above/i)).toBeVisible();
    expect(api.getResearchRun).not.toHaveBeenCalled();
  });
});

describe('ResearchWorkspace New research', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSignedIn({ id: 'user-a', email: 'test@example.com', email_verified: true });
    authMock.user = { id: 'user-a', email: 'test@example.com' };
    authMock.useRealProvider = false;
    vi.mocked(api.listResearchRuns).mockResolvedValue({ items: [], next_cursor: null });
    // Each run under its own id, so the workspace records each one it opens.
    vi.mocked(api.getResearchRun).mockImplementation(async (id: string) => ({ ...informationalRun, run_id: id }));
  });
  afterEach(() => vi.unstubAllEnvs());

  function renderApp(route: string) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    function HistoryButtons() {
      const navigate = useNavigate();
      return (
        <>
          <button type="button" onClick={() => navigate(-1)}>
            Browser back
          </button>
          <button type="button" onClick={() => navigate(1)}>
            Forward
          </button>
        </>
      );
    }
    return renderWithRouter(
      <QueryClientProvider client={queryClient}>
        <nav>
          <Link to="/app/research">Sidebar Research</Link>
          <Link to="/app/workbench">Workbench</Link>
          <Link to="/app/research/other-run">Other run</Link>
          <Link to="/app/research" state={{ focusSearch: true }}>
            Sidebar New research
          </Link>
          <HistoryButtons />
        </nav>
        <Routes>
          <Route path="/app/research" element={<ResearchWorkspace />} />
          <Route path="/app/research/:runId" element={<ResearchWorkspace />} />
          <Route path="/app/workbench" element={<p>Workbench page</p>} />
        </Routes>
      </QueryClientProvider>,
      { route }
    );
  }
  const blank = /Enter a US equity symbol above/i;

  it('opens a blank, focused search from a run, and Research stays there', async () => {
    renderApp(`/app/research/${informationalRun.run_id}`);
    await userEvent.click(await screen.findByRole('button', { name: 'New research' }));
    expect(await screen.findByText(blank)).toBeInTheDocument();
    expect(screen.getByLabelText(/US equity symbol/i)).toHaveFocus();
    expect(screen.getByLabelText(/US equity symbol/i)).toHaveValue('');

    await userEvent.click(screen.getByRole('link', { name: 'Workbench' }));
    await userEvent.click(screen.getByRole('link', { name: 'Sidebar Research' }));
    expect(await screen.findByText(blank)).toBeInTheDocument();
  });

  it('empties a typed symbol when New research arrives from outside the workspace (the sidebar)', async () => {
    renderApp('/app/research');
    await userEvent.type(await screen.findByLabelText(/US equity symbol/i), 'AA');
    await userEvent.click(screen.getByRole('link', { name: 'Sidebar New research' }));
    expect(screen.getByLabelText(/US equity symbol/i)).toHaveValue('');
    expect(screen.getByLabelText(/US equity symbol/i)).toHaveFocus();
  });

  it('keeps a typed symbol when Back returns to a New research entry', async () => {
    renderApp(`/app/research/${informationalRun.run_id}`);
    await userEvent.click(await screen.findByRole('button', { name: 'New research' }));
    expect(await screen.findByText(blank)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Other run' }));
    expect(await screen.findByText(informationalRun.summary!)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/US equity symbol/i), 'AAPL');
    await userEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(await screen.findByText(blank)).toBeInTheDocument();
    expect(screen.getByLabelText(/US equity symbol/i)).toHaveValue('AAPL');
  });

  it('keeps the run one Back step away', async () => {
    renderApp(`/app/research/${informationalRun.run_id}`);
    await userEvent.click(await screen.findByRole('button', { name: 'New research' }));
    expect(await screen.findByText(blank)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(await screen.findByText(informationalRun.summary!)).toBeInTheDocument();
  });

  it('keeps the blank search blank when Back returns to it after another run opened', async () => {
    renderApp(`/app/research/${informationalRun.run_id}`);
    await userEvent.click(await screen.findByRole('button', { name: 'New research' }));
    expect(await screen.findByText(blank)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Other run' }));
    expect(await screen.findByText(informationalRun.summary!)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(await screen.findByText(blank)).toBeInTheDocument();
  });

  it('keeps a blank search opened from Research blank when Back returns to it after another run opened', async () => {
    renderApp(`/app/research/${informationalRun.run_id}`);
    await userEvent.click(await screen.findByRole('button', { name: 'New research' }));
    expect(await screen.findByText(blank)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Workbench' }));
    await userEvent.click(screen.getByRole('link', { name: 'Sidebar Research' }));
    expect(await screen.findByText(blank)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Other run' }));
    expect(await screen.findByText(informationalRun.summary!)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(await screen.findByText(blank)).toBeInTheDocument();
  });

  it('keeps the first entry of the tab blank when Back returns to it after a run opened', async () => {
    renderApp('/app/research');
    expect(await screen.findByText(blank)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Other run' }));
    expect(await screen.findByText(informationalRun.summary!)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(await screen.findByText(blank)).toBeInTheDocument();
  });

  it('stays home when Back returns there after leaving before a run started there was created', async () => {
    const pendingRun = deferred<typeof informationalRun>();
    vi.mocked(api.createResearchRun).mockReturnValueOnce(pendingRun.promise);
    renderApp('/app/workbench');
    await userEvent.click(screen.getByRole('link', { name: 'Sidebar Research' }));
    await userEvent.type(await screen.findByLabelText(/US equity symbol/i), 'AAPL');
    await userEvent.click(screen.getByRole('button', { name: /Run research/i }));
    await userEvent.click(screen.getByRole('link', { name: 'Workbench' }));
    expect(screen.getByText('Workbench page')).toBeInTheDocument();
    await act(async () => pendingRun.resolve({ ...informationalRun, run_id: 'created-run' }));
    await userEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(await screen.findByText(blank)).toBeInTheDocument();
  });

  it('leaves the focus alone when Back returns to a New research entry', async () => {
    renderApp(`/app/research/${informationalRun.run_id}`);
    await userEvent.click(await screen.findByRole('link', { name: 'Sidebar New research' }));
    expect(screen.getByLabelText(/US equity symbol/i)).toHaveFocus();
    await userEvent.click(screen.getByRole('link', { name: 'Other run' }));
    expect(await screen.findByText(informationalRun.summary!)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(await screen.findByText(blank)).toBeInTheDocument();
    expect(screen.getByLabelText(/US equity symbol/i)).not.toHaveFocus();
  });

  it('keeps the blank search blank when Forward returns to it', async () => {
    renderApp(`/app/research/${informationalRun.run_id}`);
    await userEvent.click(await screen.findByRole('button', { name: 'New research' }));
    expect(await screen.findByText(blank)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(await screen.findByText(informationalRun.summary!)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Forward' }));
    expect(await screen.findByText(blank)).toBeInTheDocument();
  });

  it('focuses the blank search when New research opens it', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[{ pathname: '/app/research', state: { focusSearch: true } }]}>
          <Routes>
            <Route path="/app/research" element={<ResearchWorkspace />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(await screen.findByText(blank)).toBeInTheDocument();
    expect(screen.getByLabelText(/US equity symbol/i)).toHaveFocus();
  });

  it('leaves focus alone on an ordinary visit to the blank search', async () => {
    renderApp('/app/research');
    expect(await screen.findByText(blank)).toBeInTheDocument();
    expect(screen.getByLabelText(/US equity symbol/i)).not.toHaveFocus();
  });

  it('is not offered on the blank search', async () => {
    renderApp('/app/research');
    expect(await screen.findByText(blank)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New research' })).toBeNull();
  });
});

