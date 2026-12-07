import { useLayoutEffect } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Terminal from './Terminal';
import UserSettingsPanel from '../components/UserSettingsPanel';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'a@b.c' }, signOut: vi.fn() }),
}));

vi.mock('../features/research/ResearchHistory', () => ({
  default: () => <div>history stub</div>,
}));

const renderTerminal = (route = '/app/settings/display') =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path="/app" element={<Terminal />}>
            <Route path="research" element={<div>Research home</div>} />
            <Route path="settings/:tab" element={<UserSettingsPanel />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

const dir = () => document.documentElement.dataset.dir;

afterEach(() => {
  vi.unstubAllEnvs();
  localStorage.clear();
  delete document.documentElement.dataset.dir;
});

describe('Terminal direction colours', () => {
  it('applies the stored theme on mount when the flag is on, and removes it on unmount', () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    localStorage.setItem('vantage:display', '{"direction":"blueorange"}');
    const { unmount } = renderTerminal('/app/settings/profile');
    expect(dir()).toBe('blueorange');
    unmount();
    expect(dir()).toBeUndefined();
  });

  it('sets the theme before paint, in the same layout phase as the first render', () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    localStorage.setItem('vantage:display', '{"direction":"blueorange"}');
    // A later sibling's layout effect runs after Terminal's layout effects but before any
    // passive effect, so it sees what the browser would paint first.
    let atLayout: string | undefined;
    function Probe() {
      useLayoutEffect(() => {
        atLayout = document.documentElement.dataset.dir;
      }, []);
      return null;
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/app/settings/profile']}>
          <Routes>
            <Route path="/app" element={<><Terminal /><Probe /></>}>
              <Route path="settings/:tab" element={<UserSettingsPanel />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(atLayout).toBe('blueorange');
  });

  it('does no display work with the flag off: no data-dir and no read of the preference', () => {
    localStorage.setItem('vantage:display', '{"direction":"blueorange"}');
    const getItem = vi.spyOn(Storage.prototype, 'getItem');
    renderTerminal('/app/research');
    expect(dir()).toBeUndefined();
    expect(getItem.mock.calls.filter(([key]) => key === 'vantage:display')).toEqual([]);
    getItem.mockRestore();
  });

  it('leaves <html> alone when the flag is off, whatever is stored', () => {
    localStorage.setItem('vantage:display', '{"direction":"blueorange"}');
    renderTerminal('/app/settings/profile');
    expect(dir()).toBeUndefined();
  });

  it('sets no theme for an invalid stored value', () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    localStorage.setItem('vantage:display', '{"direction":"purple"}');
    renderTerminal('/app/settings/profile');
    expect(dir()).toBeUndefined();
  });

  it('switches the theme at once when Settings › Display changes it, and persists it', async () => {
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    renderTerminal();
    expect(dir()).toBeUndefined();

    await userEvent.click(screen.getByRole('radio', { name: 'Blue / orange' }));
    expect(dir()).toBe('blueorange');
    expect(JSON.parse(localStorage.getItem('vantage:display')!).direction).toBe('blueorange');

    await userEvent.click(screen.getByRole('radio', { name: 'Green / red' }));
    expect(dir()).toBeUndefined();
    expect(JSON.parse(localStorage.getItem('vantage:display')!).direction).toBe('greenred');
  });
});
