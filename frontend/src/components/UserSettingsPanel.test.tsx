import { screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderWithRouter } from '../test/renderWithRouter';
import UserSettingsPanel from './UserSettingsPanel';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', email: 'operator@example.com' },
    signOut: vi.fn(),
  }),
}));

vi.mock('../features/research/ResearchHistory', () => ({
  default: () => <div>history stub</div>,
}));

const renderPanel = (route: string) =>
  renderWithRouter(
    <QueryClientProvider client={new QueryClient()}>
      <UserSettingsPanel />
    </QueryClientProvider>,
    { route, path: '/app/settings/:tab' }
  );

describe('UserSettingsPanel', () => {
  it('shows the profile tab at /app/settings/profile', () => {
    renderPanel('/app/settings/profile');
    expect(screen.getByText('operator@example.com')).toBeVisible();
  });

  it('offers Start fresh for this tab on the profile tab', () => {
    renderPanel('/app/settings/profile');
    expect(screen.getByRole('heading', { name: 'This tab' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Start fresh' })).toBeVisible();
    expect(screen.getByText(/Your research history is kept/)).toBeVisible();
  });

  it('offers a password change on the profile tab', () => {
    renderPanel('/app/settings/profile');
    expect(screen.getByRole('heading', { name: 'Password' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Change password' })).toBeVisible();
  });

  it('shows the run log at /app/settings/runs', () => {
    renderPanel('/app/settings/runs');
    expect(screen.getByText('history stub')).toBeVisible();
  });

  it('renders tabs as links, not buttons', () => {
    renderPanel('/app/settings/profile');
    expect(screen.getByRole('link', { name: /User Profile/i })).toHaveAttribute(
      'href',
      '/app/settings/profile'
    );
    expect(screen.getByRole('link', { name: /Research Run Log/i })).toHaveAttribute(
      'href',
      '/app/settings/runs'
    );
  });
});
