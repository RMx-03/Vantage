import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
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

describe('useReportSelection', () => {
  it('keeps its action callbacks stable across state changes', () => {
    const { result } = renderHook(() => useReportSelection());
    const before = result.current;
    act(() => before.setTab('sources'));
    expect(result.current.selection.tab).toBe('sources');
    for (const k of ['selectReason', 'selectEvidence', 'setFilter', 'setTab'] as const) {
      expect(result.current[k]).toBe(before[k]);
    }
  });
});
