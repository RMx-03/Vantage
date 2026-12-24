import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { renderWithRouter } from '../../test/renderWithRouter';
import SideNav from './SideNav';
import BottomNav from './BottomNav';
import Breadcrumb from './Breadcrumb';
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

  it('holds places only: the brand, the destinations, the email and Sign out', async () => {
    vi.stubEnv('VITE_RESEARCH_WORKBENCH_ENABLED', 'true');
    renderSideNav('/app/research');
    expect(screen.getByText('Vantage')).toBeVisible();
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/app/research',
      '/app/workbench',
      '/app/settings',
    ]);
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Collapse sidebar', 'Sign out']);
    expect(screen.getByText('operator@example.com')).toHaveAttribute('title', 'operator@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(auth.signOut).toHaveBeenCalledOnce();
    vi.unstubAllEnvs();
  });

  it('names every control in the icon rail and gives it a tooltip, with no visible labels', () => {
    renderSideNav('/app/research', true);
    for (const item of navItems()) {
      expect(screen.getByRole('link', { name: item.label })).toHaveAttribute('title', item.label);
    }
    expect(screen.getByRole('button', { name: 'Sign out' })).toHaveAttribute('title', 'Sign out');
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Research')).not.toBeInTheDocument();
    expect(screen.queryByText('operator@example.com')).not.toBeInTheDocument();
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
    expect(screen.getByRole('link', { name: /Research/ })).toHaveAttribute('aria-current', 'page');
  });
});

describe('Breadcrumb', () => {
  it('links each step of the path and marks the current page, which is not a link', () => {
    renderWithRouter(<Breadcrumb path={[{ label: 'Workbench', to: '/app/workbench?pick=a' }]} current="New experiment" />, {
      route: '/app/workbench/new',
    });
    const path = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(path).getByRole('link', { name: 'Workbench' })).toHaveAttribute('href', '/app/workbench?pick=a');
    expect(within(path).getByText('New experiment')).toHaveAttribute('aria-current', 'page');
    expect(within(path).queryByRole('link', { name: 'New experiment' })).toBeNull();
  });

  it('has a Back button on a page below another, and none on a top page', () => {
    const { unmount } = renderWithRouter(<Breadcrumb current="Workbench" />);
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    unmount();
    renderWithRouter(<Breadcrumb path={[{ label: 'Workbench', to: '/app/workbench' }]} current="Compare" />);
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
  });
});
