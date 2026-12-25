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

/** The first `max` items by rank: that very ticker, its start, then the name. `exact` says whether the first kind is there. */
export function bestMatches<T>(items: readonly T[], rank: (item: T) => ReturnType<typeof matchRank>, max: number) {
  const ranked: T[][] = [[], [], []];
  for (const item of items) {
    const r = rank(item);
    if (r !== null) ranked[r].push(item);
  }
  return { items: ranked.flat().slice(0, max), exact: ranked[0].length > 0 };
}

/**
 * The option Enter takes when none was marked, or -1 for the text as typed. The text stands unless
 * it reads as a company's name: a whole word of one ("ford"), or longer than the tickers of funds,
 * which the company list does not have ("micro", not "spy").
 */
export function suggestedOption(
  options: readonly { name: string }[],
  text: string,
  { valid, known }: { valid: boolean; known: boolean },
): number {
  if (!valid || (!known && text.length > 4)) return 0;
  if (known) return -1;
  return options.findIndex(({ name }) => ` ${name.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `.includes(` ${text} `));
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
