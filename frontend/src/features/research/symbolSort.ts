import type { ComponentProps } from 'react';
import type { StatusChip } from '../../components/ui';
import type { ResearchSymbol } from '../../types/research';

export type SortKey = 'symbol' | 'date' | 'runs' | 'status';
export interface SymbolSort {
  key: SortKey;
  direction: 'asc' | 'desc';
}

/** The run a symbol opens: the one whose values its row shows. */
export const runToOpen = ({ completed, newest }: ResearchSymbol) => (completed ?? newest).run_id;

export function statusOf({ newest, completed }: ResearchSymbol): ComponentProps<typeof StatusChip> {
  if (completed?.run_id === newest.run_id) return { status: completed.research_status };
  return {
    status: newest.workflow_status === 'failed' ? 'failed' : 'unknown',
    label: completed ? `newer run ${newest.workflow_status}` : newest.workflow_status,
  };
}

/** What a heading's first click gives; the second click reverses it, and the third returns to the newest runs first. */
const FIRST: Record<SortKey, SymbolSort['direction']> = { symbol: 'asc', date: 'desc', runs: 'desc', status: 'asc' };

export function nextSort(sort: SymbolSort | null, key: SortKey): SymbolSort | null {
  const first = FIRST[key];
  if (sort?.key !== key) return { key, direction: first };
  return sort.direction === first ? { key, direction: first === 'asc' ? 'desc' : 'asc' } : null;
}

export function parseSort(text: string | null): SymbolSort | null {
  const [key, direction] = (text ?? '').split('-');
  return Object.hasOwn(FIRST, key) && (direction === 'asc' || direction === 'desc')
    ? { key: key as SortKey, direction }
    : null;
}

const VALUES: Record<SortKey, (s: ResearchSymbol) => string | number | null> = {
  symbol: (s) => s.symbol,
  date: (s) => (s.completed?.as_of ? Date.parse(s.completed.as_of) : null),
  runs: (s) => s.run_count,
  status: (s) => {
    const { status, label } = statusOf(s);
    return label ?? status;
  },
};

/** Sorted copy; ties keep the newest run first, and a symbol without the value goes last either way. */
export function sortSymbols(symbols: readonly ResearchSymbol[], sort: SymbolSort | null): readonly ResearchSymbol[] {
  if (!sort) return symbols;
  const value = VALUES[sort.key];
  const sign = sort.direction === 'asc' ? 1 : -1;
  return [...symbols].sort((x, y) => {
    const [a, b] = [value(x), value(y)];
    if (a === null || b === null) return Number(a === null) - Number(b === null);
    return a < b ? -sign : a > b ? sign : 0;
  });
}
