import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { renderWithRouter } from '../../test/renderWithRouter';
import { EMPTY_FORM } from '../../features/workbench/specBuilder';
import { readSession, writeSession } from '../../lib/sessionState';
import { LAST_RESEARCH_PATH, WORKBENCH_DRAFT } from '../../lib/tabState';
import SideNav from './SideNav';
import BottomNav from './BottomNav';
import { navItems } from './navItems';

const auth = vi.hoisted(() => ({ signOut: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'owner-1', email: 'operator@example.com' }, signOut: auth.signOut }),
}));

const renderSideNav = (route: string, collapsed = false) =>
  renderWithRouter(<SideNav collapsed={collapsed} onToggle={() => {}} />, { route });

describe('SideNav', () => {
  it('renders every configured destination', () => {
    renderSideNav('/app/research');
    for (const item of navItems()) {
      expect(screen.getByText(item.label)).toBeVisible();
    }
  });

  it('marks the active destination with aria-current', () => {
    renderSideNav('/app/settings/profile');
    expect(screen.getByRole('link', { name: /Settings/i })).toHaveAttribute('aria-current', 'page');
  });

  it('renders phase-2 destinations as disabled, not links', () => {
    renderSideNav('/app/research');
    expect(screen.queryByRole('link', { name: /Portfolio/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Portfolio, Phase 2' })).toBeDisabled();
  });

  it('shows the brand, New research, Start fresh, the email and Sign out, with no Navigation heading', async () => {
    renderSideNav('/app/research');
    expect(screen.getByText('Vantage')).toBeVisible();
    expect(screen.getByRole('button', { name: 'New research' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Start fresh' })).toBeVisible();
    expect(screen.getByText('operator@example.com')).toHaveAttribute('title', 'operator@example.com');
    expect(screen.queryByText('Navigation')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(auth.signOut).toHaveBeenCalledOnce();
  });

  describe('icon rail', () => {
    it('names every control and gives it a tooltip, with no visible labels', () => {
      renderSideNav('/app/research', true);
      for (const item of navItems().filter((i) => i.to)) {
        expect(screen.getByRole('link', { name: item.label })).toHaveAttribute('title', item.label);
      }
      for (const name of ['New research', 'Start fresh', 'Sign out']) {
        expect(screen.getByRole('button', { name })).toHaveAttribute('title', name);
      }
      expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByText('Terminal')).not.toBeInTheDocument();
      expect(screen.queryByText('operator@example.com')).not.toBeInTheDocument();
    });

    it('keeps phase-2 destinations disabled, named with their phase', () => {
      renderSideNav('/app/research', true);
      const portfolio = screen.getByRole('button', { name: 'Portfolio, Phase 2' });
      expect(portfolio).toBeDisabled();
      expect(portfolio).toHaveAttribute('title', 'Portfolio, Phase 2');
    });
  });

  describe('actions', () => {
    beforeEach(() => sessionStorage.clear());

    function ResearchProbe() {
      const { state } = useLocation();
      return <p>research page{(state as { focusSearch?: boolean } | null)?.focusSearch ? ', focus the search' : ''}</p>;
    }
    const renderWithResearch = (collapsed: boolean) =>
      render(
        <MemoryRouter initialEntries={['/app/research/r1']}>
          <SideNav collapsed={collapsed} onToggle={() => {}} />
          <Link to="/app/workbench">Workbench page link</Link>
          <Routes>
            <Route path="/app/workbench" element={<p>workbench page</p>} />
            <Route path="/app/research/r1" element={<p>run page</p>} />
            <Route path="/app/research" element={<ResearchProbe />} />
          </Routes>
        </MemoryRouter>,
      );

    it('New research forgets the open run and opens a focused blank search', async () => {
      writeSession(LAST_RESEARCH_PATH, 'owner-1', '/app/research/r1');
      renderWithResearch(false);
      await userEvent.click(screen.getByRole('button', { name: 'New research' }));
      expect(screen.getByText('research page, focus the search')).toBeInTheDocument();
      expect(readSession(LAST_RESEARCH_PATH, 'owner-1')).toBeUndefined();
    });

    it('Start fresh in the rail asks beside the rail when a draft would be lost; Escape cancels', async () => {
      writeSession(WORKBENCH_DRAFT, 'owner-1', { ...EMPTY_FORM, question: 'Half' });
      renderWithResearch(true);
      const trigger = screen.getByRole('button', { name: 'Start fresh' });
      await userEvent.click(trigger);
      expect(screen.getByRole('group', { name: 'Start fresh' })).toBeVisible();
      expect(screen.getByRole('button', { name: 'Discard draft and start fresh' })).toHaveFocus();
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('group', { name: 'Start fresh' })).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();
      expect(screen.getByText('run page')).toBeInTheDocument();

      await userEvent.click(trigger);
      await userEvent.click(screen.getByRole('button', { name: 'Discard draft and start fresh' }));
      expect(screen.getByText('research page, focus the search')).toBeInTheDocument();
      expect(readSession(WORKBENCH_DRAFT, 'owner-1')).toBeUndefined();
      // The sidebar outlives the page: the confirmation closes once it has acted.
      expect(screen.queryByRole('group', { name: 'Start fresh' })).not.toBeInTheDocument();
    });

    it.each([
      ['open sidebar', false],
      ['rail', true],
    ])('in the %s, the confirmation closes on its trigger, an outside click and a page change', async (_name, collapsed) => {
      writeSession(WORKBENCH_DRAFT, 'owner-1', { ...EMPTY_FORM, question: 'Half' });
      renderWithResearch(collapsed);
      const group = () => screen.queryByRole('group', { name: 'Start fresh' });
      const trigger = () => screen.getByRole('button', { name: 'Start fresh' });

      await userEvent.click(trigger());
      expect(group()).toBeInTheDocument();
      if (collapsed) {
        await userEvent.click(trigger());
        expect(group()).not.toBeInTheDocument();
        await userEvent.click(trigger());
      }
      await userEvent.click(screen.getByText('run page'));
      expect(group()).not.toBeInTheDocument();

      await userEvent.click(trigger());
      screen.getByRole('link', { name: 'Workbench page link' }).focus();
      await userEvent.keyboard('{Enter}');
      expect(screen.getByText('workbench page')).toBeInTheDocument();
      expect(group()).not.toBeInTheDocument();
      expect(readSession(WORKBENCH_DRAFT, 'owner-1')).toBeDefined();
    });
  });

  describe('workbench flag', () => {
    afterEach(() => vi.unstubAllEnvs());

    it('hides the Workbench destination while the flag is off', () => {
      vi.stubEnv('VITE_RESEARCH_WORKBENCH_ENABLED', 'false');
      renderSideNav('/app/research');
      expect(screen.queryByText('Workbench')).not.toBeInTheDocument();
    });

    it('links to the workbench when the flag is true', () => {
      vi.stubEnv('VITE_RESEARCH_WORKBENCH_ENABLED', 'true');
      renderSideNav('/app/research');
      expect(screen.getByRole('link', { name: /Workbench/i })).toHaveAttribute('href', '/app/workbench');
    });
  });
});

describe('BottomNav', () => {
  it('uses design tokens, not hex colours, and marks the active destination', () => {
    const { container } = renderWithRouter(<BottomNav />, { route: '/app/research' });
    expect(container.innerHTML).not.toMatch(/#[0-9a-f]{3,6}\b/i);
    expect(screen.getByRole('link', { name: /Terminal/ })).toHaveAttribute('aria-current', 'page');
  });
});
