import { useState, type ComponentProps } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ResearchSymbol } from '../../types/research';
import { useUpdateSearch } from '../../lib/searchParams';
import { matchRank, useCompanies, useCompanyNames } from './companies';
import { NoSymbols, SymbolTable } from './SymbolTable';
import { nextSort, parseSort, sortSymbols } from './symbolSort';

const PAGE = 25;

/** Every symbol the user has researched. The filter, order and length live in the URL, so Back returns to them. */
export default function AllSymbols({
  symbols,
  onOpened,
  ...empty
}: {
  /** All of the user's symbols, newest run first. */
  symbols: readonly ResearchSymbol[];
  onOpened: () => void;
} & ComponentProps<typeof NoSymbols>) {
  const [params] = useSearchParams();
  const updateSearch = useUpdateSearch();
  // The URL follows the box: it is updated in a transition, which would lag behind the typing.
  const [filter, setFilter] = useState(() => params.get('q') ?? '');
  const sort = parseSort(params.get('sort'));
  const shown = Math.max(PAGE, Number(params.get('show')) || 0);
  // Without the company list the filter still finds symbols.
  const names = useCompanyNames(useCompanies(symbols.length > 0).data?.companies);
  const text = filter.trim().toLowerCase();
  const found = sortSymbols(
    text ? symbols.filter((s) => matchRank([s.symbol], names.get(s.symbol) ?? '', text) !== null) : symbols,
    sort,
  );
  const count = Math.min(shown, found.length);

  return (
    <section
      aria-labelledby="all-symbols-title"
      className="flex flex-col bg-surface-container-low border border-outline-variant min-w-0"
    >
      <div className="flex items-center gap-3 px-3 h-11 border-b border-outline-variant/40">
        <h1
          id="all-symbols-title"
          className="font-headline text-[11px] font-bold uppercase tracking-widest text-primary whitespace-nowrap"
        >
          Your symbols
        </h1>
        {symbols.length > 0 && (
          <>
            <p role="status" className="text-[10px] font-label text-outline whitespace-nowrap">
              {text ? `${found.length} of ${symbols.length}` : symbols.length}
            </p>
            <p className="hidden md:block text-[10px] font-label text-outline truncate">
              From your saved runs, not live prices
            </p>
            <input
              type="search"
              aria-label="Filter your symbols"
              placeholder="Filter by symbol or company"
              value={filter}
              onChange={(e) => {
                const { value } = e.target;
                setFilter(value);
                updateSearch((p) => {
                  if (value) p.set('q', value);
                  else p.delete('q');
                  p.delete('show');
                });
              }}
              className="ml-auto w-72 min-w-0 h-7 px-2 bg-surface-container border border-outline-variant focus:border-primary focus:outline-none font-label text-xs text-on-surface placeholder:text-outline transition-colors"
            />
          </>
        )}
      </div>
      <div className="@container">
        {symbols.length === 0 ? (
          <NoSymbols {...empty} />
        ) : found.length === 0 ? (
          <p className="p-6 text-sm text-on-surface-variant">None of your symbols matches.</p>
        ) : (
          <SymbolTable
            symbols={found.slice(0, count)}
            onOpened={onOpened}
            sort={sort}
            onSort={(key) =>
              updateSearch((p) => {
                const next = nextSort(parseSort(p.get('sort')), key);
                if (next) p.set('sort', `${next.key}-${next.direction}`);
                else p.delete('sort');
              })
            }
          />
        )}
      </div>
      {found.length > PAGE && (
        <div className="flex items-center gap-3 px-3 py-2 border-t border-outline-variant/40 font-label text-[11px] text-outline">
          <p>
            Showing {count} of {found.length}
          </p>
          {count < found.length && (
            <button
              type="button"
              onClick={() => updateSearch((p) => p.set('show', String(count + PAGE)))}
              className="px-3 h-8 uppercase tracking-widest border border-outline-variant text-on-surface hover:border-outline transition-colors"
            >
              Show {Math.min(PAGE, found.length - count)} more
            </button>
          )}
        </div>
      )}
    </section>
  );
}
