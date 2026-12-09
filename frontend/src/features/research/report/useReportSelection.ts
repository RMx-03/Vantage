import { useMemo, useReducer } from 'react';
import type { SourceType } from '../../../types/research';

export interface ReportSelection {
  reason: string | null;
  evidence: string | null;
  /** 'all' | 'cited' | a source_type | 'reason:<CODE>' */
  filter: string;
  tab: string;
}

/** What the reducer needs to know about an evidence item, so it never sees the whole run. */
export interface EvidenceFacts {
  sourceType: SourceType;
  cited: boolean;
  reasonCodes: readonly string[];
}

export type ReportSelectionAction =
  | { type: 'selectReason'; code: string }
  | { type: 'selectEvidence'; id: string; facts: EvidenceFacts }
  | { type: 'setFilter'; filter: string }
  | { type: 'setTab'; tab: string };

export const initialSelection: ReportSelection = {
  reason: null,
  evidence: null,
  filter: 'all',
  // B and C open on their reasons tab; A has none and resolves to its first (AI).
  tab: 'why',
};

/** Whether a Sources filter keeps an evidence item. */
export const matchesFilter = (filter: string, f: EvidenceFacts): boolean =>
  filter === 'all' ||
  (filter === 'cited'
    ? f.cited
    : filter.startsWith('reason:')
      ? f.reasonCodes.includes(filter.slice(7))
      : filter === f.sourceType);

export function reportSelectionReducer(
  s: ReportSelection,
  a: ReportSelectionAction,
): ReportSelection {
  switch (a.type) {
    case 'selectReason':
      return { ...s, reason: s.reason === a.code ? null : a.code };
    case 'selectEvidence':
      return {
        ...s,
        evidence: a.id,
        tab: 'sources',
        filter: matchesFilter(s.filter, a.facts) ? s.filter : 'all',
      };
    case 'setFilter':
      // A reason's linked sources live in the Sources tab; show them where they are.
      return a.filter.startsWith('reason:')
        ? { ...s, filter: a.filter, tab: 'sources' }
        : { ...s, filter: a.filter };
    case 'setTab':
      return { ...s, tab: a.tab };
  }
}

/** A layout may lack the requested tab (mode B has no Sources): fall back to its first. */
export const resolveTab = (requested: string, available: readonly string[]): string =>
  available.includes(requested) ? requested : (available[0] ?? requested);

export function useReportSelection() {
  const [selection, dispatch] = useReducer(reportSelectionReducer, initialSelection);
  // Stable callbacks, so memoised panels do not re-render on every selection change.
  const actions = useMemo(
    () => ({
      selectReason: (code: string) => dispatch({ type: 'selectReason', code }),
      selectEvidence: (id: string, facts: EvidenceFacts) =>
        dispatch({ type: 'selectEvidence', id, facts }),
      setFilter: (filter: string) => dispatch({ type: 'setFilter', filter }),
      setTab: (tab: string) => dispatch({ type: 'setTab', tab }),
    }),
    [],
  );
  return { selection, ...actions };
}
