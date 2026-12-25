import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { renderWithRouter } from '../test/renderWithRouter';
import { mockViewport } from '../test/mockViewport';
import { msReviewRunV3 } from '../test/fixtures';
import { priceWindowFixture } from '../test/priceBars';
import ResearchReport from '../features/research/report/ResearchReport';
import UserSettingsPanel from './UserSettingsPanel';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', email: 'operator@example.com' },
    signOut: vi.fn(),
  }),
}));

// The report's price chart asks for the run's stored window.
vi.mock('../api/researchRuns', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/researchRuns')>()),
  getPriceWindow: vi.fn(async () => priceWindowFixture),
}));

vi.mock('../features/research/ResearchHistory', () => ({
  default: () => <div>history stub</div>,
}));

const renderPanel = () =>
  renderWithRouter(
    <QueryClientProvider client={new QueryClient()}>
      <UserSettingsPanel />
    </QueryClientProvider>,
    { route: '/app/settings', path: '/app/settings' },
  );

const stored = () => JSON.parse(localStorage.getItem('vantage:display') ?? 'null');

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('UserSettingsPanel › Display (report-modes flag on)', () => {
  const flagOn = () => vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');

  it('shows the display settings beside the account', () => {
    flagOn();
    renderPanel();
    const display = within(screen.getByRole('region', { name: 'Display' }));
    expect(display.getByRole('group', { name: 'Gain and loss colours' })).toBeVisible();
    expect(display.getByRole('group', { name: 'Report layout' })).toBeVisible();
    expect(display.getByText('Saved in this browser')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Account' })).toBeVisible();
  });

  it('starts from the defaults when the stored value is invalid', () => {
    flagOn();
    localStorage.setItem('vantage:display', '{"direction":"purple","mode":"Z"}');
    renderPanel();
    expect(screen.getByRole('radio', { name: 'Green / red' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Workstation' })).toBeChecked();
  });

  it('saves the direction colours', async () => {
    flagOn();
    renderPanel();
    await userEvent.click(screen.getByRole('radio', { name: 'Blue / orange' }));
    expect(screen.getByRole('radio', { name: 'Blue / orange' })).toBeChecked();
    expect(stored()).toEqual({ direction: 'blueorange', mode: 'A' });
  });

  it('previews ▲ +1.99% and ▼ −9.52% in each theme', () => {
    flagOn();
    renderPanel();
    for (const [name, dir] of [
      ['Green / red', 'greenred'],
      ['Blue / orange', 'blueorange'],
    ]) {
      const option = screen.getByRole('radio', { name }).closest('label')!;
      const preview = option.querySelector(`[data-dir="${dir}"]`) as HTMLElement;
      expect(preview).not.toBeNull();
      expect(within(preview).getByText('+1.99%', { exact: false })).toHaveClass('text-pos');
      expect(within(preview).getByText('−9.52%', { exact: false })).toHaveClass('text-neg');
      expect(preview.textContent).toBe('▲ +1.99%▼ −9.52%');
    }
  });

  it('lists the four modes with the screen-size rule', () => {
    flagOn();
    renderPanel();
    const modes = within(screen.getByRole('group', { name: 'Report layout' }));
    expect(modes.getAllByRole('radio').map((r) => r.getAttribute('value'))).toEqual(['A', 'B', 'C', 'D']);
    for (const name of ['Workstation', 'Quadrants', 'Snapshot sheet', 'Stacked']) {
      const radio = modes.getByRole('radio', { name });
      expect(radio).toHaveAccessibleDescription(/\w/);
      expect(radio.closest('label')!.querySelector('svg')).not.toBeNull();
    }
    expect(screen.getByText(/smaller than 1280 × 700 always use Stacked/)).toBeVisible();
  });

  it('saves the default mode, and the report opens in it', async () => {
    flagOn();
    mockViewport(1440, 900);
    const { unmount } = renderPanel();
    await userEvent.click(screen.getByRole('radio', { name: 'Stacked' }));
    expect(stored()).toEqual({ direction: 'greenred', mode: 'D' });
    unmount();

    const report = () =>
      render(
        <MemoryRouter>
          <QueryClientProvider client={new QueryClient()}>
            <ResearchReport run={msReviewRunV3} history={[]} historical={false} exhausted={false} onCheckAgain={vi.fn()} />
          </QueryClientProvider>
        </MemoryRouter>,
      );
    const first = report();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Sources' })).toBeInTheDocument();
    first.unmount();

    const panel = renderPanel();
    await userEvent.click(screen.getByRole('radio', { name: 'Workstation' }));
    expect(stored().mode).toBe('A');
    panel.unmount();
    report();
    expect(screen.getByRole('tablist', { name: 'Interpretation and sources' })).toBeInTheDocument();
  });
});

describe('UserSettingsPanel › Display (report-modes flag off)', () => {
  it('has no display settings', () => {
    renderPanel();
    expect(screen.queryByRole('region', { name: 'Display' })).not.toBeInTheDocument();
    expect(screen.getByText('operator@example.com')).toBeVisible();
  });
});
