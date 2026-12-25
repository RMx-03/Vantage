import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderWithRouter } from '../test/renderWithRouter';
import UserSettingsPanel from './UserSettingsPanel';

const signOut = vi.fn();
let verified = true;
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', email: 'operator@example.com', email_verified: verified },
    signOut,
  }),
}));

vi.mock('../features/research/ResearchHistory', () => ({
  default: () => <div>history stub</div>,
}));

const renderPanel = () =>
  renderWithRouter(
    <QueryClientProvider client={new QueryClient()}>
      <UserSettingsPanel />
    </QueryClientProvider>,
    { route: '/app/settings', path: '/app/settings' }
  );

beforeEach(() => {
  signOut.mockReset().mockResolvedValue(undefined);
  verified = true;
});

describe('UserSettingsPanel', () => {
  it('shows the account and its work on one page, without tabs', () => {
    renderPanel();
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    const account = screen.getByRole('region', { name: 'Account' });
    expect(account).toHaveTextContent('operator@example.com');
    expect(account).toHaveTextContent('Email verified');
    expect(account).toHaveTextContent('user-1');
    expect(screen.getByRole('button', { name: 'Copy account ID' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Your work' })).toBeVisible();
    expect(screen.queryAllByRole('link')).toEqual([]);
  });

  it('says when the email is not verified yet', () => {
    verified = false;
    renderPanel();
    expect(screen.getByRole('region', { name: 'Account' })).toHaveTextContent('Email not verified yet');
  });

  it('signs out', async () => {
    renderPanel();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('offers Start fresh and says what it keeps', () => {
    renderPanel();
    expect(screen.getByRole('button', { name: 'Start fresh' })).toBeVisible();
    expect(screen.getByText(/Your research history is kept/)).toBeVisible();
  });

  it('opens the password fields only when asked', async () => {
    renderPanel();
    expect(screen.queryByLabelText('Current password')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Change your password' }));
    expect(screen.getByLabelText('Current password')).toHaveFocus();
    await userEvent.type(screen.getByLabelText('Current password'), 'typed');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel the password change' }));
    expect(screen.queryByLabelText('Current password')).toBeNull();
    // Nothing typed is kept.
    await userEvent.click(screen.getByRole('button', { name: 'Change your password' }));
    expect(screen.getByLabelText('Current password')).toHaveValue('');
  });

  it('opens the research history over the page, and closing it stays on Settings', async () => {
    renderPanel();
    expect(screen.queryByText('history stub')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Open research history' }));
    expect(screen.getByRole('dialog', { name: 'Research History' })).toHaveTextContent('history stub');
    await userEvent.click(screen.getByRole('button', { name: /close/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('region', { name: 'Account' })).toBeVisible();
  });
});
