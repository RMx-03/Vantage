import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Landing from './Landing';
import { TEST_USER } from '../test/authHelpers';
import type { AuthUser } from '../types/auth';

const auth = vi.hoisted(() => ({ user: null as AuthUser | null, loading: false }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }));

function Arrived() {
  const { pathname, state } = useLocation();
  return <p>{`${pathname} ${state?.mode ?? 'no mode'}`}</p>;
}
const renderLanding = () =>
  render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="*" element={<Arrived />} />
      </Routes>
    </MemoryRouter>,
  );
const header = () => within(screen.getByRole('banner'));

beforeEach(() => {
  auth.user = null;
  auth.loading = false;
});

describe('the landing page', () => {
  it('says what Vantage is in its one main heading', () => {
    renderLanding();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('End-of-day stock research you can check.');
  });

  it('sends a visitor to the form each link names', async () => {
    const { unmount } = renderLanding();
    await userEvent.click(header().getByRole('link', { name: 'Create account' }));
    expect(screen.getByText('/auth register')).toBeInTheDocument();
    unmount();
    renderLanding();
    await userEvent.click(header().getByRole('link', { name: 'Sign in' }));
    expect(screen.getByText('/auth no mode')).toBeInTheDocument();
  });

  it('offers the app, and no account links, to someone signed in', async () => {
    auth.user = TEST_USER;
    renderLanding();
    expect(screen.queryByRole('link', { name: /create account|sign in/i })).not.toBeInTheDocument();
    await userEvent.click(header().getByRole('link', { name: 'Open Vantage' }));
    expect(screen.getByText('/app no mode')).toBeInTheDocument();
  });

  it('shows the signed-out header while the session is still being checked', () => {
    auth.loading = true;
    renderLanding();
    expect(header().getByRole('link', { name: 'Create account' })).toBeInTheDocument();
  });

  it('has a target for every link down the page', () => {
    renderLanding();
    const anchors = screen.getAllByRole('link').map((a) => a.getAttribute('href')!);
    expect(anchors).not.toContain('#');
    for (const href of anchors.filter((h) => h.startsWith('#'))) {
      expect(document.getElementById(href.slice(1)), href).toBeInTheDocument();
    }
  });

  it('marks the drafts that break a rule', async () => {
    renderLanding();
    await waitFor(() => expect(screen.getAllByText('Discarded')).toHaveLength(3));
    expect(screen.getByText('Kept')).toBeInTheDocument();
  });

  it('calls the company invented and carries no advice language', () => {
    const { container } = renderLanding();
    expect(screen.getByRole('contentinfo')).toHaveTextContent(/invented company/i);
    expect(container.textContent).not.toMatch(/\b(buy|sell|approved|rejected|recommend\w*)\b|confidence/i);
  });
});
