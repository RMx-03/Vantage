import { useCallback, useSyncExternalStore } from 'react';

/** Whether a media query matches, kept current. False where matchMedia is missing (jsdom, SSR). */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window.matchMedia !== 'function') return () => {};
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => typeof window.matchMedia === 'function' && window.matchMedia(query).matches,
    () => false,
  );
}

/** The viewport fits a one-screen report (modes A, B, C); below it every mode stacks. */
export const useFitsViewport = () => useMediaQuery('(min-width:1280px) and (min-height:700px)');

/** Wide enough for the metrics table's Win and Δ prev columns. */
export const useWideViewport = () => useMediaQuery('(min-width:1400px)');
