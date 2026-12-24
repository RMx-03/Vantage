import type { ComponentProps } from 'react';
import { Link } from 'react-router-dom';
import type { ResearchSymbol } from '../../types/research';
import { NoSymbols, SymbolTable } from './SymbolTable';

/** The home page keeps room for the company list; every other symbol is one click away. */
const PREVIEW = 6;

/** The research page before a run is open: the user's most recent symbols, with values from their saved runs. */
export default function SymbolBoard({
  symbols,
  onOpened,
  ...empty
}: {
  /** All of the user's symbols, newest run first. */
  symbols: readonly ResearchSymbol[];
  /** Called when a run or the full list opens, since the link that held focus is about to go. */
  onOpened: () => void;
} & ComponentProps<typeof NoSymbols>) {
  return (
    <section
      aria-labelledby="symbol-board-title"
      className="flex flex-col shrink-0 max-h-[50%] bg-surface-container-low border border-outline-variant min-w-0"
    >
      <div className="flex items-center gap-3 px-3 h-9 shrink-0 border-b border-outline-variant/40">
        <h1
          id="symbol-board-title"
          className="font-headline text-[11px] font-bold uppercase tracking-widest text-primary whitespace-nowrap"
        >
          Your symbols
        </h1>
        {symbols.length > 0 && (
          <p className="mr-auto text-[10px] font-label text-outline truncate">
            {symbols.length > PREVIEW && `${PREVIEW} most recent · `}From your saved runs, not live prices
          </p>
        )}
        {symbols.length > PREVIEW && (
          <Link
            to="/app/research/symbols"
            onClick={onOpened}
            className="font-label text-[11px] text-on-surface underline underline-offset-4 decoration-outline hover:decoration-on-surface whitespace-nowrap"
          >
            View all {symbols.length}
          </Link>
        )}
      </div>
      <div className="@container min-h-0 overflow-auto">
        {symbols.length > 0 ? (
          <SymbolTable symbols={symbols.slice(0, PREVIEW)} onOpened={onOpened} />
        ) : (
          <NoSymbols {...empty} />
        )}
      </div>
    </section>
  );
}
