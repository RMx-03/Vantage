import { createElement, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigationType } from 'react-router-dom';
import { msReviewRunV3 } from '../../../test/fixtures';
import {
  initialSelection,
  reportSelectionReducer as reduce,
  resolveTab,
  useReportSelection,
  type EvidenceFacts,
} from './useReportSelection';

const news: EvidenceFacts = { sourceType: 'news', cited: false, reasonCodes: [] };

describe('reportSelectionReducer', () => {
  it('selectReason toggles', () => {
    const on = reduce(initialSelection, { type: 'selectReason', code: 'ELEVATED_VOLATILITY' });
    expect(on.reason).toBe('ELEVATED_VOLATILITY');
    expect(reduce(on, { type: 'selectReason', code: 'ELEVATED_VOLATILITY' }).reason).toBeNull();
  });

  it('selectEvidence opens the sources tab', () => {
    const s = reduce(initialSelection, { type: 'selectEvidence', id: 'ev1', facts: news });
    expect(s).toMatchObject({ evidence: 'ev1', tab: 'sources', filter: 'all' });
  });

  it('selectEvidence keeps a filter that already shows the item', () => {
    const s = reduce(
      { ...initialSelection, filter: 'news' },
      { type: 'selectEvidence', id: 'ev1', facts: news },
    );
    expect(s.filter).toBe('news');
  });

  it('selectEvidence clears a filter that would hide the item', () => {
    for (const filter of ['filing', 'cited', 'reason:OTHER']) {
      const s = reduce(
        { ...initialSelection, filter },
        { type: 'selectEvidence', id: 'ev1', facts: news },
      );
      expect(s.filter).toBe('all');
    }
  });

  it('selectEvidence keeps a reason filter that links the item', () => {
    const s = reduce(
      { ...initialSelection, filter: 'reason:X' },
      { type: 'selectEvidence', id: 'ev1', facts: { ...news, reasonCodes: ['X'] } },
    );
    expect(s.filter).toBe('reason:X');
  });

  it('setFilter on a reason opens the sources tab, so the linked sources are visible', () => {
    const s = reduce(initialSelection, { type: 'setFilter', filter: 'reason:CODE' });
    expect(s).toMatchObject({ filter: 'reason:CODE', tab: 'sources' });
  });

  it('setFilter on any other filter keeps the current tab', () => {
    for (const filter of ['all', 'cited', 'news', 'filing', 'insider_transaction']) {
      expect(reduce(initialSelection, { type: 'setFilter', filter }).tab).toBe(initialSelection.tab);
    }
  });

  it('starts on the reasons tab, which a layout without one resolves to its first tab', () => {
    expect(initialSelection.tab).toBe('why');
  });

  it('setFilter accepts reason filters', () => {
    expect(reduce(initialSelection, { type: 'setFilter', filter: 'reason:CODE' }).filter).toBe(
      'reason:CODE',
    );
  });

  it('setTab sets the requested tab', () => {
    expect(reduce(initialSelection, { type: 'setTab', tab: 'sources' }).tab).toBe('sources');
  });
});

describe('resolveTab', () => {
  it('keeps an available tab', () => {
    expect(resolveTab('sources', ['ai', 'sources'])).toBe('sources');
  });

  it('falls back to the first tab when the layout lacks it (mode B has no Sources)', () => {
    expect(resolveTab('sources', ['ai', 'metrics'])).toBe('ai');
  });
});

const NEWS_ID = 'finnhub-144155984';

/** The hook inside a router at `url`, with the location it leaves behind. */
function renderSelection(url = '/app/research/r1', hasSourcesTab = false) {
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(MemoryRouter, { initialEntries: ['/app/research', url], initialIndex: 1 }, children);
  return renderHook(
    () => ({ ...useReportSelection(msReviewRunV3, hasSourcesTab), location: useLocation(), navType: useNavigationType() }),
    { wrapper },
  );
}

describe('useReportSelection', () => {
  it('keeps its action callbacks stable across state changes', () => {
    const { result } = renderSelection();
    const before = result.current;
    act(() => before.setTab('sources'));
    expect(result.current.selection.tab).toBe('sources');
    for (const k of ['selectReason', 'selectEvidence', 'setFilter', 'setTab'] as const) {
      expect(result.current[k]).toBe(before[k]);
    }
  });

  it('starts from the defaults with no params', () => {
    expect(renderSelection().result.current.selection).toEqual(initialSelection);
  });

  it('reads the selection from the url', () => {
    const { result } = renderSelection(
      `/app/research/r1?tab=sources&filter=cited&reason=ELEVATED_VOLATILITY&evidence=${NEWS_ID}`,
    );
    expect(result.current.selection).toEqual({
      tab: 'sources',
      filter: 'cited',
      reason: 'ELEVATED_VOLATILITY',
      evidence: NEWS_ID,
    });
  });

  it('writes choices to the url without adding a Back step and omits defaults', () => {
    const { result } = renderSelection('/app/research/r1?chart=price');
    act(() => result.current.setTab('sources'));
    act(() => result.current.setFilter('news'));
    expect(result.current.navType).toBe('REPLACE');
    expect(new URLSearchParams(result.current.location.search).toString()).toBe(
      'chart=price&tab=sources&filter=news',
    );
    act(() => result.current.setTab('why'));
    act(() => result.current.setFilter('all'));
    expect(result.current.location.search).toBe('?chart=price');
  });

  it('makes only an automatic switch to an existing Sources tab a Back step', () => {
    const jump = (hasSourcesTab: boolean) => {
      const { result } = renderSelection('/app/research/r1', hasSourcesTab);
      act(() => result.current.selectEvidence(NEWS_ID, news));
      return result;
    };
    const { current } = jump(true);
    expect(current.navType).toBe('PUSH');
    expect(jump(false).current.navType).toBe('REPLACE');

    // Already on Sources, or the user's own tab: nothing to come back from.
    const own = renderSelection('/app/research/r1', true).result;
    act(() => own.current.setTab('sources'));
    expect(own.current.navType).toBe('REPLACE');
    act(() => own.current.selectEvidence(NEWS_ID, news));
    expect(own.current.navType).toBe('REPLACE');
  });

  it('applies the reducer rules through the url', () => {
    const { result } = renderSelection('/app/research/r1?filter=filing');
    act(() => result.current.selectEvidence(NEWS_ID, news));
    expect(result.current.selection).toMatchObject({ evidence: NEWS_ID, tab: 'sources', filter: 'all' });
    act(() => result.current.selectReason('ELEVATED_VOLATILITY'));
    act(() => result.current.selectReason('ELEVATED_VOLATILITY'));
    expect(result.current.selection.reason).toBeNull();
    expect(result.current.location.search).toBe(`?tab=sources&evidence=${NEWS_ID}`);
  });

  it('keeps both of two choices made in one event', () => {
    // QuadrantsLayout selects evidence and then restores its tab in the same click.
    const { result } = renderSelection('/app/research/r1?tab=ai');
    act(() => {
      result.current.selectEvidence(NEWS_ID, news);
      result.current.setTab('ai');
    });
    expect(result.current.selection).toMatchObject({ evidence: NEWS_ID, tab: 'ai' });
  });

  it.each([
    ['an unknown filter', 'filter=bogus', { filter: 'all' }],
    ['a reason filter for a reason the run lacks', 'filter=reason:NOPE', { filter: 'all' }],
    ['a reason filter for a reason the run has', 'filter=reason:ELEVATED_VOLATILITY', { filter: 'reason:ELEVATED_VOLATILITY' }],
    ['a source type filter', 'filter=insider_transaction', { filter: 'insider_transaction' }],
    ['a reason the run lacks', 'reason=NOPE', { reason: null }],
    ['evidence the run lacks', 'evidence=nope', { evidence: null }],
    // An unknown tab is resolved against the layout's tabs (resolveTab), not here.
    ['an unknown tab', 'tab=bogus', { tab: 'bogus' }],
  ])('falls back on %s', (_name, query, expected) => {
    expect(renderSelection(`/app/research/r1?${query}`).result.current.selection).toMatchObject(expected);
  });
});
