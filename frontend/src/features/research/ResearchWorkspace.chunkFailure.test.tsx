import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Route, Routes } from 'react-router-dom';
import { renderWithRouter } from '../../test/renderWithRouter';
import ResearchWorkspace from './ResearchWorkspace';

// The lazy report chunk fails to load (offline, or a stale deploy hash).
vi.mock('./report/FlaggedReport', () => {
  throw new Error('Failed to fetch dynamically imported module');
});
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'user-a', email: 'a@example.com' }, signOut: vi.fn() }),
}));
vi.mock('../../api/researchRuns', () => ({
  createResearchRun: vi.fn(),
  getResearchRun: vi.fn(() => new Promise(() => {})),
  listResearchRuns: vi.fn(async () => ({ items: [], next_cursor: null })),
  listSymbols: vi.fn(async () => []),
}));

describe('ResearchWorkspace when the report chunk fails to load', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('shows the load-failure box, keeps the shell, and reloads on Try again', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    renderWithRouter(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <nav>App shell</nav>
        <Routes>
          <Route path="/app/research/:runId" element={<ResearchWorkspace />} />
        </Routes>
      </QueryClientProvider>,
      { route: '/app/research/run-1' },
    );

    expect(await screen.findByText('Failed to load research run.')).toBeInTheDocument();
    expect(screen.getByText('App shell')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reload).toHaveBeenCalledOnce();
  });
});
