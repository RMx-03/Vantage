import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import Terminal from './Terminal';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'a@b.c' }, signOut: vi.fn() }),
}));

function renderTerminal(route: string, client: QueryClient) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path="/app" element={<Terminal />}>
            <Route path="research" element={<div>Research home</div>} />
            <Route
              path="research/:runId"
              element={<Link to="/app/research/run-2">Next run</Link>}
            />
            <Route path="settings/:tab" element={<div>Settings</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Terminal sidebar collapse', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('toggles the sidebar via the toggle button', async () => {
    renderTerminal('/app/research', new QueryClient());

    const toggleButton = screen.getByRole('button', { name: /Collapse sidebar/i });
    expect(toggleButton).toHaveAttribute('aria-expanded', 'true');

    await userEvent.click(toggleButton);

    expect(toggleButton).toHaveAttribute('aria-label', 'Expand sidebar');
    expect(toggleButton).toHaveAttribute('aria-expanded', 'false');
    expect(localStorage.getItem('vantage:sidebar-open')).toBe('false');

    await userEvent.click(toggleButton);
    expect(toggleButton).toHaveAttribute('aria-label', 'Collapse sidebar');
    expect(toggleButton).toHaveAttribute('aria-expanded', 'true');
    expect(localStorage.getItem('vantage:sidebar-open')).toBe('true');
  });

  it('toggles the sidebar with Ctrl+B shortcut', async () => {
    renderTerminal('/app/research', new QueryClient());

    const toggleButton = screen.getByRole('button', { name: /Collapse sidebar/i });
    expect(toggleButton).toHaveAttribute('aria-expanded', 'true');

    await userEvent.keyboard('{Control>}b{/Control}');
    expect(toggleButton).toHaveAttribute('aria-expanded', 'false');

    await userEvent.keyboard('{Control>}b{/Control}');
    expect(toggleButton).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('Terminal shell', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('has no top bar: no banner landmark, and the sidebar holds the brand and the account', () => {
    renderTerminal('/app/research', new QueryClient());
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
    const sidebar = screen.getByRole('complementary', { name: 'Sidebar' });
    for (const name of ['New research', 'Start fresh', 'Sign out']) {
      expect(within(sidebar).getByRole('button', { name })).toBeInTheDocument();
    }
    expect(within(sidebar).getByRole('link', { name: 'Terminal' })).toBeInTheDocument();
    expect(within(sidebar).getByRole('link', { name: 'Settings' })).toBeInTheDocument();
    expect(within(sidebar).getByText('a@b.c')).toBeInTheDocument();
    expect(within(sidebar).getByText('Vantage')).toBeInTheDocument();
  });

  it('collapses to a rail whose controls stay reachable by keyboard', async () => {
    renderTerminal('/app/research', new QueryClient());
    await userEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    const sidebar = screen.getByRole('complementary', { name: 'Sidebar' });
    expect(sidebar).not.toHaveAttribute('inert');
    expect(sidebar).not.toHaveAttribute('aria-hidden');

    screen.getByRole('button', { name: 'Expand sidebar' }).focus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'New research' })).toHaveFocus();
    await userEvent.tab();
    expect(within(sidebar).getByRole('link', { name: 'Terminal' })).toHaveFocus();
  });

  it('opens collapsed when the stored preference says so', () => {
    localStorage.setItem('vantage:sidebar-open', 'false');
    renderTerminal('/app/research', new QueryClient());
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false');
  });
});
