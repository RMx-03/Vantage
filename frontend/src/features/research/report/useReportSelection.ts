import { useLayoutEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ResearchRun, SourceType } from '../../../types/research';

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

const SOURCE_TYPES: readonly string[] = ['news', 'filing', 'insider_transaction'] satisfies SourceType[];
const KEYS = ['tab', 'filter', 'reason', 'evidence'] as const;

/** The selection a URL asks for, with anything this run cannot show dropped to its default. */
function readSelection(params: URLSearchParams, run: Pick<ResearchRun, 'reasons' | 'sources'>): ReportSelection {
  const hasReason = (code: string) => run.reasons.some((r) => r.code === code);
  const filter = params.get('filter') ?? 'all';
  const reason = params.get('reason');
  const evidence = params.get('evidence');
  return {
    // An unknown tab is left to resolveTab, which knows the layout's tabs.
    tab: params.get('tab') ?? initialSelection.tab,
    filter:
      filter === 'cited' || SOURCE_TYPES.includes(filter) || (filter.startsWith('reason:') && hasReason(filter.slice(7)))
        ? filter
        : 'all',
    reason: reason && hasReason(reason) ? reason : null,
    evidence: evidence && run.sources.some((s) => s.evidence_id === evidence) ? evidence : null,
  };
}

/** `params` with the selection written in; defaults are left out, other params kept. */
function writeSelection(params: URLSearchParams, s: ReportSelection): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const k of KEYS) {
    const v = s[k];
    if (v === null || v === initialSelection[k]) next.delete(k);
    else next.set(k, v);
  }
  return next;
}

/** The report's selection, kept in the URL so it survives leaving the page, Back and reload. */
export function useReportSelection(run: Pick<ResearchRun, 'reasons' | 'sources'>) {
  const [params, setParams] = useSearchParams();
  const selection = useMemo(() => readSelection(params, run), [params, run]);
  // Two actions in one event (QuadrantsLayout) must build on each other, before any re-render.
  const latest = useRef({ selection, setParams });
  useLayoutEffect(() => {
    latest.current = { selection, setParams };
  });
  // Stable callbacks, so memoised panels do not re-render on every selection change.
  const actions = useMemo(() => {
    const dispatch = (a: ReportSelectionAction) => {
      const next = reportSelectionReducer(latest.current.selection, a);
      latest.current.selection = next;
      // replace: a tab or filter click must not add a Back step.
      latest.current.setParams((prev) => writeSelection(prev, next), { replace: true });
    };
    return {
      selectReason: (code: string) => dispatch({ type: 'selectReason', code }),
      selectEvidence: (id: string, facts: EvidenceFacts) => dispatch({ type: 'selectEvidence', id, facts }),
      setFilter: (filter: string) => dispatch({ type: 'setFilter', filter }),
      setTab: (tab: string) => dispatch({ type: 'setTab', tab }),
    };
  }, []);
  return { selection, ...actions };
}
