import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { EMPTY_FORM } from '../features/workbench/specBuilder';
import { readSession, writeSession } from '../lib/sessionState';
import { CREATED_RUNS, LAST_RESEARCH_PATH, SESSION_REPORT_MODE, WORKBENCH_DRAFT } from '../lib/tabState';
import StartFresh from './StartFresh';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'owner-1', email: 'operator@example.com' } }),
}));

function ResearchProbe() {
  const { state } = useLocation();
  return <p>research page{(state as { focusSearch?: boolean } | null)?.focusSearch ? ', focus the search' : ''}</p>;
}

const renderStartFresh = () =>
  render(
    <MemoryRouter initialEntries={['/app/settings/profile']}>
      <Routes>
        <Route path="/app/settings/profile" element={<StartFresh />} />
        <Route path="/app/research" element={<ResearchProbe />} />
      </Routes>
    </MemoryRouter>,
  );

function seed() {
  writeSession(LAST_RESEARCH_PATH, 'owner-1', '/app/research/r1');
  writeSession(SESSION_REPORT_MODE, 'owner-1', 'B');
  writeSession(CREATED_RUNS, 'owner-1', ['r1']);
}

describe('StartFresh', () => {
  it('forgets the tab at once and opens a focused blank search when no draft would be lost', async () => {
    seed();
    renderStartFresh();
    await userEvent.click(screen.getByRole('button', { name: 'Start fresh' }));
    expect(screen.getByText('research page, focus the search')).toBeInTheDocument();
    expect(readSession(LAST_RESEARCH_PATH, 'owner-1')).toBeUndefined();
    expect(readSession(SESSION_REPORT_MODE, 'owner-1')).toBeUndefined();
    expect(readSession(CREATED_RUNS, 'owner-1')).toEqual(['r1']);
  });

  it('asks before discarding a Workbench draft, and Cancel keeps everything', async () => {
    seed();
    writeSession(WORKBENCH_DRAFT, 'owner-1', { ...EMPTY_FORM, question: 'Half' });
    renderStartFresh();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Start fresh' }));
    expect(screen.getByText(/Workbench draft will be discarded/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Discard draft and start fresh' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText(/Workbench draft will be discarded/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Start fresh' })).toHaveFocus();
    expect(readSession(WORKBENCH_DRAFT, 'owner-1')).toBeDefined();
    expect(readSession(LAST_RESEARCH_PATH, 'owner-1')).toBe('/app/research/r1');

    await user.click(screen.getByRole('button', { name: 'Start fresh' }));
    await user.click(screen.getByRole('button', { name: 'Discard draft and start fresh' }));
    expect(screen.getByText('research page, focus the search')).toBeInTheDocument();
    expect(readSession(WORKBENCH_DRAFT, 'owner-1')).toBeUndefined();
  });
});
