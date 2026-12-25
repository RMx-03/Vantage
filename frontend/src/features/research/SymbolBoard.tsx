import { useState, type ComponentProps } from 'react';
import type { ResearchSymbol } from '../../types/research';
import { SYMBOL_SORT, keepListPlace } from '../../lib/tabState';
import { readSession, writeSession } from '../../lib/sessionState';
import { matchRank, useCompanies, useCompanyNames } from './companies';
import ListBox, { ScrollRows, type ListSize } from './ListBox';
import { NoSymbols, SymbolTable } from './SymbolTable';
import { nextSort, parseSort, sortSymbols, type SortKey } from './symbolSort';
import { useListFilter } from './useListFilter';

/** Every symbol the user has researched, with values from their saved runs. */
export default function SymbolBoard({
  ownerId,
  size,
  symbols,
  onOpened,
  ...empty
}: {
  ownerId: string | null;
  size: ListSize;
  /** All of the user's symbols, newest run first. */
  symbols: readonly ResearchSymbol[];
  /** Called when a run opens, since the link that held focus is about to go. */
  onOpened: () => void;
} & ComponentProps<typeof NoSymbols>) {
  const [filter, changeFilter] = useListFilter('symbols', ownerId);
  const [order, setOrder] = useState(() => readSession<string>(SYMBOL_SORT, ownerId));
  const sort = parseSort(order ?? null);
  const changeSort = (key: SortKey) => {
    const next = nextSort(sort, key);
    const text = next ? `${next.key}-${next.direction}` : undefined;
    setOrder(text);
    keepListPlace('symbols', null);
    writeSession(SYMBOL_SORT, ownerId, text);
  };
  // Without the company list the filter still finds symbols.
  const names = useCompanyNames(useCompanies(symbols.length > 0).data?.companies);
  const text = filter.trim().toLowerCase();
  const found = sortSymbols(
    text ? symbols.filter((s) => matchRank([s.symbol], names.get(s.symbol) ?? '', text) !== null) : symbols,
    sort,
  );
  const listed = symbols.length > 0;
  const view = `${order ?? ''} ${filter}`;

  return (
    <ListBox
      list="symbols"
      size={size}
      title="Your symbols"
      heading="h1"
      count={listed ? `${text ? `${found.length} of ` : ''}${symbols.length}` : undefined}
      note={listed ? 'Saved runs, not live prices' : undefined}
      filter={
        listed
          ? { label: 'Filter your symbols', placeholder: 'Filter by symbol or company', value: filter, onChange: changeFilter }
          : undefined
      }
    >
      {!listed ? (
        <div className="grow min-h-0 overflow-y-auto">
          <NoSymbols {...empty} />
        </div>
      ) : found.length === 0 ? (
        <p className="grow min-h-0 overflow-y-auto p-6 text-sm text-on-surface-variant">None of your symbols matches.</p>
      ) : (
        <ScrollRows list="symbols" ownerId={ownerId} view={view} total={found.length}>
          {(rows) => (
            <SymbolTable
              symbols={found.slice(0, rows)}
              total={found.length}
              onOpened={onOpened}
              sort={sort}
              onSort={changeSort}
            />
          )}
        </ScrollRows>
      )}
    </ListBox>
  );
}
