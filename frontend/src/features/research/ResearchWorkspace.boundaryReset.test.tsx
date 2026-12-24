import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, Route, Routes } from 'react-router-dom';
import { renderWithRouter } from '../../test/renderWithRouter';
import { msReviewRunV3 } from '../../test/fixtures';
import ResearchWorkspace from './ResearchWorkspace';

// The report throws while rendering run-bad; any other run renders.
vi.mock('./report/FlaggedReport', () => ({
  default: ({ report }: { report: { run: { run_id: string } } | null }) => {
    if (report?.run.run_id === 'run-bad') throw new Error('render failure');
    return <div>{report ? `report ${report.run.run_id}` : 'loading'}</div>;
  },
}));
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'user-a', email: 'a@example.com' }, signOut: vi.fn() }),
}));
vi.mock('../../api/researchRuns', () => ({
  createResearchRun: vi.fn(),
  getResearchRun: vi.fn(async (id: string) => ({ ...msReviewRunV3, run_id: id })),
  listResearchRuns: vi.fn(async () => ({ items: [], next_cursor: null })),
  listSymbols: vi.fn(async () => []),
}));

describe('ResearchWorkspace error boundary', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('resets when another run is opened', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderWithRouter(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Link to="/app/research/run-good">open good</Link>
        <Routes>
          <Route path="/app/research/:runId" element={<ResearchWorkspace />} />
        </Routes>
      </QueryClientProvider>,
      { route: '/app/research/run-bad' },
    );

    expect(await screen.findByText('Failed to load research run.')).toBeInTheDocument();
    await userEvent.click(screen.getByText('open good'));
    expect(await screen.findByText('report run-good')).toBeInTheDocument();
    expect(screen.queryByText('Failed to load research run.')).not.toBeInTheDocument();
  });
});
