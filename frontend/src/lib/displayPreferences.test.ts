import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { reportModesEnabled } from './flags';
import { readDisplayPreferences, useDisplayPreference, writeDisplayPreferences } from './displayPreferences';
import { readSession, writeSession } from './sessionState';

const defaults = { direction: 'greenred', mode: 'A' };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  localStorage.clear();
});

describe('displayPreferences', () => {
  it('returns defaults when nothing is stored', () => {
    expect(readDisplayPreferences()).toEqual(defaults);
  });

  it('returns defaults when storage throws, and writing does not throw', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readDisplayPreferences()).toEqual(defaults);
    expect(() => writeDisplayPreferences({ mode: 'B' })).not.toThrow();
  });

  it('never hands out the shared defaults object', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    readDisplayPreferences().mode = 'D';
    expect(readDisplayPreferences()).toEqual(defaults);
  });

  it('returns defaults for an invalid mode or malformed JSON', () => {
    localStorage.setItem('vantage:display', '{"mode":"Z"}');
    expect(readDisplayPreferences()).toEqual(defaults);
    localStorage.setItem('vantage:display', 'not json');
    expect(readDisplayPreferences()).toEqual(defaults);
  });

  it('round-trips values and merges partial writes', () => {
    writeDisplayPreferences({ mode: 'C', direction: 'blueorange' });
    expect(readDisplayPreferences()).toEqual({ mode: 'C', direction: 'blueorange' });
    writeDisplayPreferences({ mode: 'D' });
    expect(readDisplayPreferences()).toEqual({ mode: 'D', direction: 'blueorange' });
  });
});

describe('writeDisplayPreferences and the session report mode', () => {
  it('a saved mode replaces the mode chosen in the report header; a direction leaves it', () => {
    writeSession('report-mode', 'u1', 'B');
    writeDisplayPreferences({ direction: 'blueorange' });
    expect(readSession('report-mode', 'u1')).toBe('B');
    writeDisplayPreferences({ mode: 'C' });
    expect(readSession('report-mode', 'u1')).toBeUndefined();
  });
});

describe('reportModesEnabled', () => {
  it('is off by default and on only for "true"', () => {
    expect(reportModesEnabled()).toBe(false);
    vi.stubEnv('VITE_RESEARCH_REPORT_MODES_ENABLED', 'true');
    expect(reportModesEnabled()).toBe(true);
  });
});

describe('useDisplayPreference', () => {
  it('reads the stored value, and defaults for an invalid one', () => {
    localStorage.setItem('vantage:display', '{"direction":"blueorange","mode":"Z"}');
    expect(renderHook(() => useDisplayPreference('direction')).result.current).toBe('blueorange');
    expect(renderHook(() => useDisplayPreference('mode')).result.current).toBe('A');
  });

  it('follows writes in this tab and storage events from other tabs', () => {
    const { result } = renderHook(() => useDisplayPreference('mode'));
    act(() => writeDisplayPreferences({ mode: 'D' }));
    expect(result.current).toBe('D');

    localStorage.setItem('vantage:display', '{"mode":"B"}');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'vantage:display' }));
    });
    expect(result.current).toBe('B');
  });
});
