import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listCompanies, type Company } from '../../api/companies';

export function useCompanies(enabled = true) {
  return useQuery({ queryKey: ['companies'], queryFn: listCompanies, staleTime: Infinity, enabled });
}

/** How `text` (trimmed, lower case) finds a ticker or name: 0 that very ticker, 1 its start, 2 the name, null not at all. */
export function matchRank(tickers: readonly string[], name: string, text: string): 0 | 1 | 2 | null {
  const lower = tickers.map((t) => t.toLowerCase());
  if (lower.includes(text)) return 0;
  if (lower.some((t) => t.startsWith(text))) return 1;
  return name.toLowerCase().includes(text) ? 2 : null;
}

/** The company's ticker, unless the text names another of its share classes in full. */
export function tickerFor([ticker, , , , , others]: Company, text: string): string {
  const typed = text.trim().toUpperCase();
  return others.includes(typed) ? typed : ticker;
}

/** Company names by ticker, share classes included. */
export function useCompanyNames(companies: readonly Company[] | undefined): ReadonlyMap<string, string> {
  return useMemo(
    () => new Map(companies?.flatMap(([ticker, name, , , , others]) => [ticker, ...others].map((t) => [t, name]))),
    [companies],
  );
}
