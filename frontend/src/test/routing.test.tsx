import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { MemoryRouter, Routes, Route, Navigate, useLocation, Outlet } from 'react-router-dom';

function LocationProbe() {
  return <span data-testid="pathname">{useLocation().pathname}</span>;
}

// Mirrors the /app subtree defined in App.tsx, without auth or data providers.
function AppRoutes() {
  return (
    <Routes>
      <Route path="/app" element={<><span>shell</span><LocationProbe /><Outlet /></>}>
        <Route index element={<Navigate to="research" replace />} />
        <Route path="research" element={<span>workspace</span>} />
        <Route path="research/:runId" element={<span>workspace</span>} />
        <Route path="settings" element={<span>settings</span>} />
        <Route path="settings/*" element={<Navigate to="/app/settings" replace />} />
      </Route>
    </Routes>
  );
}

describe('app routes', () => {
  it('redirects /app to /app/research', async () => {
    render(<MemoryRouter initialEntries={['/app']}><AppRoutes /></MemoryRouter>);
    expect(await screen.findByTestId('pathname')).toHaveTextContent('/app/research');
  });

  it.each(['profile', 'display', 'runs'])('leads the old settings/%s address to the one page', async (tab) => {
    render(<MemoryRouter initialEntries={[`/app/settings/${tab}`]}><AppRoutes /></MemoryRouter>);
    expect((await screen.findByTestId('pathname')).textContent).toBe('/app/settings');
    expect(screen.getByText('settings')).toBeVisible();
  });
});
