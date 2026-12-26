import { useEffect } from 'react';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ResearchHistory from './ResearchHistory';
import { formatUtcDate } from './dateFormatters';
import { AuthProvider } from '../../context/AuthContext';
import * as api from '../../api/researchRuns';
import { historicalRun, informationalRun } from '../../test/fixtures';
import { renderWithRouter } from '../../test/renderWithRouter';

import { mockSignedIn, mockSignedOut } from '../../test/authHelpers';
import { useAuth } from '../../context/AuthContext';

import type { ResearchRun, SafeError } from '../../types/research';

vi.mock('../../api/researchRuns', () => ({
  listResearchRuns: vi.fn(),
  ApiError: class ApiError extends Error {
    status: number;
    error: SafeError;
    constructor(status: number, error: SafeError) {
      super(error?.message || 'Error');
      this.status = status;
      this.error = error;
    }
  },
}));

const priorOwnerRun: ResearchRun = {
  ...historicalRun,
  run_id: 'c0eebc99-9c0b-4ef8-bb6d-6bb9bd380c33',
  symbol: 'TSLA',
};

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
}

function seedQuery(
  queryClient: QueryClient,
  queryKey: unknown[],
  runs: ResearchRun[]
) {
  queryClient.setQueryData(queryKey, {
    pages: [{ items: runs, next_cursor: null }],
    pageParams: [undefined],
  });
}

/**
 * Seeds the signed-in owner's cache once the provider has hydrated, so the seed
 * survives the purge that hydration performs and is proven to render.
 */
async function seedSignedInOwner(
  queryClient: QueryClient,
  userId: string,
  runs: ResearchRun[]
) {
  await waitFor(() => expect(api.listResearchRuns).toHaveBeenCalled());
  act(() => {
    seedQuery(queryClient, ['research-runs', userId], runs);
  });
}

let testAuth: {
  switchOwner: (id: string) => Promise<void>;
  signOut: () => Promise<void>;
} | null = null;

function AuthProbe() {
  const { refreshUser, signOut } = useAuth();
  useEffect(() => {
    testAuth = {
      switchOwner: async (id: string) => {
        mockSignedIn({ id, email: `${id}@example.com`, email_verified: true });
        await refreshUser();
      },
      signOut: async () => {
        mockSignedOut();
        await signOut();
      },
    };
  }, [refreshUser, signOut]);
  return null;
}

function renderAsOwner(
  ui: React.ReactElement,
  userId: string | null = 'user-a',
  queryClient: QueryClient = makeQueryClient(),
  options?: { route?: string; path?: string }
) {
  if (userId) {
    mockSignedIn({
      id: userId,
      email: `${userId}@example.com`,
      email_verified: true,
    });
  } else {
    mockSignedOut();
  }
  const view = renderWithRouter(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AuthProbe />
        {ui}
      </AuthProvider>
    </QueryClientProvider>,
    options
  );
  return { ...view, queryClient };
}

function neverResolves<T>(): Promise<T> {
  return new Promise<T>(() => {});
}

describe('formatUtcDate', () => {
  it('returns Unavailable for an unparsable or empty value', () => {
    expect(formatUtcDate('not a date')).toBe('Unavailable');
    expect(formatUtcDate('')).toBe('Unavailable');
  });

  it('formats market dates in UTC', () => {
    expect(formatUtcDate('2025-01-02T00:30:00+05:30')).toBe('Jan 1, 2025');
  });

  it('keeps the market session date stable across timezone offsets', () => {
    expect(formatUtcDate('2024-12-31T23:30:00-05:00')).toBe('Jan 1, 2025');
    expect(formatUtcDate('2026-07-31T20:00:00Z')).toBe('Jul 31, 2026');
  });
});

describe('ResearchHistory', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders history items with accessible names', async () => {
    vi.mocked(api.listResearchRuns).mockResolvedValueOnce({
      items: [historicalRun],
      next_cursor: null,
    });

    renderAsOwner(<ResearchHistory />);

    const runLink = await screen.findByRole('link', {
      name: /AAPL.*Jul 31, 2026/i,
    });
    expect(runLink).toBeVisible();
    expect(runLink).toHaveAttribute('href', `/app/research/${historicalRun.run_id}`);
  });

  it('renders empty message when no history exists', async () => {
    vi.mocked(api.listResearchRuns).mockResolvedValueOnce({
      items: [],
      next_cursor: null,
    });

    renderAsOwner(<ResearchHistory />);
    expect(await screen.findByText(/no previous research runs/i)).toBeVisible();
  });

  it('groups runs under the day they ran, with their time, as-of date, close and status', async () => {
    // Built from local parts, so the day and time hold in any time zone.
    const ran = (...at: [number, number, number, number, number]) => new Date(...at).toISOString();
    const run = (run_id: string, symbol: string, created_at: string, over: Partial<ResearchRun> = {}): ResearchRun => ({
      ...informationalRun,
      run_id,
      symbol,
      created_at,
      as_of: '2026-12-23T21:00:00Z',
      last_close: 460.21,
      ...over,
    });
    vi.mocked(api.listResearchRuns).mockResolvedValue({
      items: [
        run('r1', 'MSFT', ran(2026, 11, 24, 14, 31)),
        run('r2', 'MSFT', ran(2026, 11, 24, 9, 3), { research_status: 'insufficient_data' }),
        run('r3', 'TSLA', ran(2026, 11, 19, 0, 5), {
          as_of: null,
          last_close: null,
          research_status: null,
          workflow_status: 'failed',
        }),
        run('r4', 'TJX', ran(2026, 11, 19, 0, 1), {
          data_quality: { ...informationalRun.data_quality!, prices: 'stale' },
        }),
      ],
      next_cursor: null,
    });
    renderAsOwner(<ResearchHistory />);

    const table = await screen.findByRole('table');
    const text = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) => [...row.children].map((c) => c.textContent).join('|'));
    expect(text).toEqual([
      'Dec 24, 2026',
      'MSFT|14:31|Dec 23|$460.21|informational',
      'MSFT|09:03|Dec 23|$460.21|insufficient data',
      'Dec 19, 2026',
      'TSLA|00:05|—Unavailable|—Unavailable|failed',
      expect.stringMatching(/^TJX\|00:01\|Dec 23\|.*stale.*\$460\.21\|informational$/),
    ]);
    // Two runs of one symbol for one session are told apart by name too.
    expect(within(table).getAllByRole('link', { name: /^MSFT - Dec 23, 2026/ }).map((a) => a.getAttribute('aria-label'))).toEqual([
      'MSFT - Dec 23, 2026, ran Dec 24, 2026 14:31',
      'MSFT - Dec 23, 2026, ran Dec 24, 2026 09:03',
    ]);
  });

  it('supports pagination with load more', async () => {
    vi.mocked(api.listResearchRuns)
      .mockResolvedValueOnce({
        items: [informationalRun],
        next_cursor: 'cursor-123',
      })
      .mockResolvedValueOnce({
        items: [historicalRun],
        next_cursor: null,
      });

    renderAsOwner(<ResearchHistory />);
    expect(await screen.findByText('AAPL')).toBeVisible();

    const loadMoreButton = await screen.findByRole('button', { name: /load more/i });
    expect(loadMoreButton).toBeVisible();

    await userEvent.click(loadMoreButton);
    expect(await screen.findByRole('link', { name: /AAPL.*Jul 31, 2026/i })).toBeVisible();
  });

  it('finds the runs of a symbol among every run, keeps to it on Load more, and clears', async () => {
    const msft = { ...informationalRun, run_id: 'm1', symbol: 'MSFT' };
    const older = { ...informationalRun, run_id: 'm2', symbol: 'MSFT' };
    vi.mocked(api.listResearchRuns).mockImplementation(async (before, symbol) => {
      if (!symbol) return { items: [informationalRun], next_cursor: 'all-2' };
      if (symbol !== 'MSFT') return { items: [], next_cursor: null };
      return before ? { items: [older], next_cursor: null } : { items: [msft], next_cursor: 'msft-2' };
    });
    renderAsOwner(<ResearchHistory />);
    await screen.findByRole('link', { name: /^AAPL/ });

    const filter = screen.getByRole('searchbox', { name: 'Filter runs by symbol' });
    // Only what a symbol can hold is kept.
    await userEvent.type(filter, ' ms-ft');
    expect(filter).toHaveValue('MSFT');
    expect(await screen.findByRole('link', { name: /^MSFT/ })).toBeVisible();
    expect(screen.queryByRole('link', { name: /^AAPL/ })).not.toBeInTheDocument();
    // The pause before asking: one request for the word, none for its letters.
    expect(vi.mocked(api.listResearchRuns).mock.calls).toEqual([
      [undefined, undefined],
      [undefined, 'MSFT'],
    ]);

    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(screen.getAllByRole('link', { name: /^MSFT/ })).toHaveLength(2));
    expect(api.listResearchRuns).toHaveBeenLastCalledWith('msft-2', 'MSFT');

    await userEvent.clear(filter);
    expect(await screen.findByRole('link', { name: /^AAPL/ })).toBeVisible();
    expect(filter).toHaveFocus();
  });

  it('says so when a symbol has no runs, and keeps the filter to change', async () => {
    vi.mocked(api.listResearchRuns).mockImplementation(async (_before, symbol) => ({
      items: symbol ? [] : [informationalRun],
      next_cursor: null,
    }));
    renderAsOwner(<ResearchHistory />);
    const filter = await screen.findByRole('searchbox', { name: 'Filter runs by symbol' });
    await userEvent.type(filter, 'zz');
    expect(await screen.findByText('No runs of a symbol starting with ZZ.')).toBeVisible();
    expect(filter).toHaveFocus();
  });

  it('offers no filter when there is no history', async () => {
    vi.mocked(api.listResearchRuns).mockResolvedValue({ items: [], next_cursor: null });
    renderAsOwner(<ResearchHistory />);
    await screen.findByText(/no previous research runs/i);
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });

  it('recovers from a history request failure', async () => {
    vi.mocked(api.listResearchRuns)
      .mockRejectedValueOnce(new Error('History is temporarily unavailable.'))
      .mockResolvedValueOnce({ items: [], next_cursor: null });

    renderAsOwner(<ResearchHistory />);

    expect(await screen.findByText('History is temporarily unavailable.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /Try again/i }));
    expect(await screen.findByText(/no previous research runs/i)).toBeVisible();
  });

  it('exposes the selected historical run to assistive technology', async () => {
    vi.mocked(api.listResearchRuns).mockResolvedValueOnce({
      items: [historicalRun],
      next_cursor: null,
    });

    renderAsOwner(
      <ResearchHistory />,
      'user-a',
      undefined,
      { route: `/app/research/${historicalRun.run_id}`, path: '/app/research/:runId' }
    );

    const selected = await screen.findByRole('link', {
      name: /AAPL.*Jul 31, 2026/i,
    });
    expect(selected).toHaveAttribute('aria-current', 'true');
  });

  it('scopes the history query to the signed-in owner', async () => {
    vi.mocked(api.listResearchRuns).mockResolvedValue({
      items: [historicalRun],
      next_cursor: null,
    });

    const { queryClient } = renderAsOwner(<ResearchHistory />, 'user-a');

    await screen.findByRole('link', { name: /AAPL.*Jul 31, 2026/i });
    expect(queryClient.getQueryData(['research-runs', 'user-a'])).toBeDefined();
    expect(queryClient.getQueryData(['research-runs'])).toBeUndefined();
  });

  it('never renders a prior owner cached runs when the new owner history fails', async () => {
    vi.mocked(api.listResearchRuns).mockRejectedValue(
      new Error('History is temporarily unavailable.')
    );

    const { queryClient } = renderAsOwner(<ResearchHistory />, 'user-b');
    expect(await screen.findByText('History is temporarily unavailable.')).toBeVisible();

    // Stale rows belonging to the previous owner are sitting in the cache,
    // both under their own scope and under the unscoped root key.
    seedQuery(queryClient, ['research-runs', 'user-a'], [priorOwnerRun]);
    seedQuery(queryClient, ['research-runs'], [priorOwnerRun]);
    expect(queryClient.getQueryData(['research-runs', 'user-a'])).toBeDefined();
    expect(screen.queryByRole('link', { name: /TSLA/i })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Try again/i }));

    expect(await screen.findByText('History is temporarily unavailable.')).toBeVisible();
    expect(screen.queryByRole('link', { name: /TSLA/i })).not.toBeInTheDocument();
    expect(queryClient.getQueryData(['research-runs', 'user-a'])).toBeDefined();
  });

  it('purges prior owner data on logout', async () => {
    vi.mocked(api.listResearchRuns).mockImplementation(neverResolves);

    const { queryClient } = renderAsOwner(<ResearchHistory />, 'user-a');
    await seedSignedInOwner(queryClient, 'user-a', [priorOwnerRun]);

    expect(await screen.findByRole('link', { name: /TSLA/i })).toBeVisible();

    await act(async () => {
      await testAuth?.signOut();
    });

    await waitFor(() =>
      expect(queryClient.getQueryData(['research-runs', 'user-a'])).toBeUndefined()
    );
    expect(screen.queryByRole('link', { name: /TSLA/i })).not.toBeInTheDocument();
  });

  it('purges prior owner data when a different user signs in', async () => {
    vi.mocked(api.listResearchRuns)
      .mockImplementationOnce(neverResolves)
      .mockResolvedValue({ items: [informationalRun], next_cursor: null });

    const { queryClient } = renderAsOwner(<ResearchHistory />, 'user-a');
    await seedSignedInOwner(queryClient, 'user-a', [priorOwnerRun]);

    expect(await screen.findByRole('link', { name: /TSLA/i })).toBeVisible();

    await act(async () => {
      await testAuth?.switchOwner('user-b');
    });

    expect(await screen.findByRole('link', { name: /AAPL.*Sep 11, 2026/i })).toBeVisible();
    expect(screen.queryByRole('link', { name: /TSLA/i })).not.toBeInTheDocument();
    expect(queryClient.getQueryData(['research-runs', 'user-a'])).toBeUndefined();
  });

  it('renders each run as a link to its own url', async () => {
    vi.mocked(api.listResearchRuns).mockResolvedValue({
      items: [informationalRun],
      next_cursor: null,
    });

    renderAsOwner(<ResearchHistory />, 'user-a', undefined, {
      route: '/app/research',
    });

    const link = await screen.findByRole('link', {
      name: new RegExp(informationalRun.symbol, 'i'),
    });
    expect(link).toHaveAttribute('href', `/app/research/${informationalRun.run_id}`);
  });

  it('works with no props, outside a panel', async () => {
    vi.mocked(api.listResearchRuns).mockResolvedValue({
      items: [informationalRun],
      next_cursor: null,
    });

    renderAsOwner(<ResearchHistory />, 'user-a', undefined, {
      route: '/app/research',
    });

    expect(
      await screen.findByRole('link', { name: new RegExp(informationalRun.symbol, 'i') })
    ).toBeVisible();
  });
});
