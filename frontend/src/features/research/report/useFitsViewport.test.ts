import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockViewport } from '../../../test/mockViewport';
import { useFitsViewport, useMediaQuery } from './useFitsViewport';

afterEach(() => vi.unstubAllGlobals());

describe('useFitsViewport', () => {
  it.each([
    [1280, 700, true],
    [1440, 900, true],
    [1279, 900, false],
    [1440, 699, false],
    [1024, 768, false],
  ])('at %i × %i fits: %s', (w, h, fits) => {
    mockViewport(w, h);
    expect(renderHook(() => useFitsViewport()).result.current).toBe(fits);
  });

  it('updates when the viewport changes and stops listening on unmount', () => {
    const vp = mockViewport(1440, 900);
    const { result, unmount } = renderHook(() => useFitsViewport());
    expect(result.current).toBe(true);
    act(() => vp.resize(1024, 768));
    expect(result.current).toBe(false);
    act(() => vp.resize(1280, 800));
    expect(result.current).toBe(true);
    unmount();
    expect(vp.listeners.size).toBe(0);
  });

  it('does not fit where matchMedia is missing, so the stacked fallback renders', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(renderHook(() => useFitsViewport()).result.current).toBe(false);
    expect(renderHook(() => useMediaQuery('(min-width:1400px)')).result.current).toBe(false);
  });
});
