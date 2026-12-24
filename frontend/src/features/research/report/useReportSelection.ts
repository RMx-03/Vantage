import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useUpdateSearch } from '../../../lib/searchParams';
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

/** Writes the selection into `params`; defaults are left out, other params kept. */
function writeSelection(params: URLSearchParams, s: ReportSelection): void {
  for (const k of KEYS) {
    const v = s[k];
    if (v === null || v === initialSelection[k]) params.delete(k);
    else params.set(k, v);
  }
}

/**
 * The report's selection, kept in the URL so it survives leaving the page, Back and reload.
 * Where the layout has a Sources tab, a choice that switches to it is a Back step, so the user
 * can return to the text it came from. Tabs and filters they pick themselves are not.
 */
export function useReportSelection(run: Pick<ResearchRun, 'reasons' | 'sources'>, hasSourcesTab = false) {
  const [params] = useSearchParams();
  const selection = useMemo(() => readSelection(params, run), [params, run]);
  const updateSearch = useUpdateSearch();
  // Callbacks stable across selection changes, so memoised panels do not re-render on each.
  const actions = useMemo(() => {
    // From the live URL, so two actions in one click (QuadrantsLayout) build on each other.
    const dispatch = (a: ReportSelectionAction) =>
      updateSearch((p) => {
        const before = readSelection(p, run);
        const after = reportSelectionReducer(before, a);
        writeSelection(p, after);
        return hasSourcesTab && a.type !== 'setTab' && after.tab !== before.tab;
      });
    return {
      selectReason: (code: string) => dispatch({ type: 'selectReason', code }),
      selectEvidence: (id: string, facts: EvidenceFacts) => dispatch({ type: 'selectEvidence', id, facts }),
      setFilter: (filter: string) => dispatch({ type: 'setFilter', filter }),
      setTab: (tab: string) => dispatch({ type: 'setTab', tab }),
    };
  }, [updateSearch, run, hasSourcesTab]);
  return { selection, ...actions };
}
