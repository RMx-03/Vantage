import { expect } from 'vitest';
import type { ResearchRun } from '../types/research';

const strings = (value: unknown): string[] =>
  typeof value === 'string'
    ? [value]
    : value && typeof value === 'object'
      ? Object.values(value).flatMap(strings)
      : [];

/**
 * The component's own copy carries no advice language. Text that came from the API
 * (news titles, labels, summaries) is removed first: a headline may use such words, the UI may not.
 */
export function expectResearchOnlyCopy(container: HTMLElement, run: ResearchRun) {
  let text = container.textContent ?? '';
  for (const s of strings(run).filter((x) => x.length > 2).sort((a, b) => b.length - a.length)) {
    text = text.replaceAll(s, ' ');
  }
  expect(text).not.toMatch(/\b(buy|sell|approved|rejected|recommend\w*)\b|confidence/i);
}
