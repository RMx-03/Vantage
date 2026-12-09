import { vi } from 'vitest';

/**
 * A `window.matchMedia` that answers min-width/min-height queries for a viewport the test
 * sets and changes. jsdom has no matchMedia, so tests that need one install this.
 */
export function mockViewport(width: number, height: number) {
  const size = { width, height };
  const listeners = new Set<() => void>();
  const matches = (query: string) =>
    [...query.matchAll(/min-(width|height):\s*(\d+)px/g)].every(
      ([, dim, px]) => size[dim as 'width' | 'height'] >= Number(px),
    );
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return matches(query);
    },
    media: query,
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  }));
  return {
    listeners,
    resize(w: number, h: number) {
      size.width = w;
      size.height = h;
      listeners.forEach((l) => l());
    },
  };
}
