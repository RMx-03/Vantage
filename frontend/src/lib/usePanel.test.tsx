import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { usePanel } from './usePanel';

const page = { pathname: '/page', search: '?tab=x', state: { blank: true } };

function renderPanel() {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={['/before', page]}>{children}</MemoryRouter>
  );
  return renderHook(() => ({ ...usePanel('history'), location: useLocation(), navigate: useNavigate() }), { wrapper })
    .result;
}

describe('usePanel', () => {
  it('opens over the same page, keeping its address and state, and Back closes it', () => {
    const panel = renderPanel();
    act(() => panel.current.show());
    expect(panel.current.open).toBe(true);
    expect(panel.current.location).toMatchObject({ pathname: '/page', search: '?tab=x', state: { blank: true } });
    act(() => panel.current.navigate(-1));
    expect(panel.current.open).toBe(false);
    expect(panel.current.location.pathname).toBe('/page');
  });

  it('does not step back from the page a link in the panel opened', () => {
    const panel = renderPanel();
    act(() => panel.current.show());
    const drawnWith = panel.current.close;
    act(() => panel.current.navigate('/next', { replace: true }));
    act(() => drawnWith());
    expect(panel.current.location.pathname).toBe('/next');
    act(() => panel.current.navigate(-1));
    expect(panel.current.location.pathname).toBe('/page');
    expect(panel.current.open).toBe(false);
  });

  it('opens once and closes once however often it is asked, and can be closed again after Forward reopens it', () => {
    const panel = renderPanel();
    act(() => {
      panel.current.show();
      panel.current.show();
    });
    const drawnWith = panel.current.close;
    act(() => {
      drawnWith();
      drawnWith();
    });
    act(() => drawnWith());
    act(() => panel.current.close());
    expect(panel.current.location.pathname).toBe('/page');

    act(() => panel.current.navigate(1));
    expect(panel.current.open).toBe(true);
    act(() => panel.current.close());
    expect(panel.current.open).toBe(false);
    expect(panel.current.location.pathname).toBe('/page');
  });
});
