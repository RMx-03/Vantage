/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Tailwind compiles at build time, so jsdom cannot see the theme. These checks guard the
// stylesheet contract the components and SVG (via var()) rely on.
const css = readFileSync('src/index.css', 'utf8');

const block = (selector: string) => {
  const start = css.indexOf(selector);
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start) + 1);
};

describe('research colour tokens', () => {
  it.each([
    'pos',
    'neg',
    'sev-info',
    'sev-warn',
    'sev-block',
    'q-fresh',
    'ev-news',
    'ev-filing',
    'ev-insider',
  ])('defines --color-%s in an always-emitted theme block', (token) => {
    expect(block('@theme static')).toMatch(new RegExp(`--color-${token}:\\s*#[0-9a-f]{6};`));
  });

  it('swaps only the direction colours for the blue/orange theme', () => {
    const swap = block(':root[data-dir="blueorange"]');
    expect(swap).toContain('--color-pos: #7ab3ff;');
    expect(swap).toContain('--color-neg: #f2a25c;');
    expect(swap.match(/--color-/g)).toHaveLength(2);
  });
});

describe('direction themes inside an element', () => {
  // Settings previews pin each theme locally, whatever <html> uses.
  it('applies blue/orange to any element that carries data-dir, not only the root', () => {
    expect(css).toMatch(/:root\[data-dir="blueorange"\],\s*\[data-dir="blueorange"\]\s*\{/);
  });

  it('pins green/red back to the default tokens', () => {
    const pin = block('[data-dir="greenred"]');
    expect(pin).toContain('--color-pos: #5fc79a;');
    expect(pin).toContain('--color-neg: #ef7f78;');
    expect(pin.match(/--color-/g)).toHaveLength(2);
  });
});

describe('scrollbars', () => {
  it('draws no track, so the bar sits on any surface', () => {
    expect(block('::-webkit-scrollbar-track')).toContain('background: transparent');
    expect(css).not.toMatch(/scrollbar-track[^}]*#000000/);
  });

  it('uses theme tokens for the thumb in each state', () => {
    expect(block('::-webkit-scrollbar-thumb {')).toContain('var(--color-outline-variant)');
    expect(block('::-webkit-scrollbar-thumb:hover')).toContain('var(--color-outline)');
    expect(block('::-webkit-scrollbar-thumb:active')).toContain('var(--color-on-surface-variant)');
  });

  it('styles Firefox without overriding Chromium scrollbars', () => {
    // Chrome 121+ ignores ::-webkit-scrollbar on elements that set scrollbar-color.
    const firefox = css.slice(css.indexOf('@supports not selector(::-webkit-scrollbar)'));
    expect(firefox).toContain('scrollbar-width: thin');
    expect(css.indexOf('scrollbar-color')).toBeGreaterThan(
      css.indexOf('@supports not selector(::-webkit-scrollbar)'),
    );
  });
});
