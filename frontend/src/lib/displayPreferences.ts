import { useSyncExternalStore } from 'react';
import type { DirectionTheme, DisplayPreferences, ReportMode } from '../types/research';

const KEY = 'vantage:display';
const DEFAULTS: DisplayPreferences = { direction: 'greenred', mode: 'A' };
const MODES: readonly ReportMode[] = ['A', 'B', 'C', 'D'];
const DIRECTIONS: readonly DirectionTheme[] = ['greenred', 'blueorange'];
/** Same-tab subscribers; the `storage` event only reaches other tabs. */
const listeners = new Set<() => void>();

export function readDisplayPreferences(): DisplayPreferences {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    return {
      direction: DIRECTIONS.includes(p.direction as DirectionTheme)
        ? (p.direction as DirectionTheme)
        : DEFAULTS.direction,
      mode: MODES.includes(p.mode as ReportMode) ? (p.mode as ReportMode) : DEFAULTS.mode,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function writeDisplayPreferences(p: Partial<DisplayPreferences>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readDisplayPreferences(), ...p }));
    listeners.forEach((l) => l());
  } catch {
    // ignore storage errors
  }
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener('storage', onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onChange);
  };
}

/** One display preference, kept current across writes in this tab and in others. */
export function useDisplayPreference<K extends keyof DisplayPreferences>(key: K): DisplayPreferences[K] {
  return useSyncExternalStore(subscribe, () => readDisplayPreferences()[key]);
}
