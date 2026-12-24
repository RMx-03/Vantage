import { useEffect, useId, useMemo, useState, type KeyboardEvent, type RefObject } from 'react';
import type { Company } from '../../api/companies';
import type { ResearchSymbol } from '../../types/research';
import { matchRank, tickerFor, useCompanies, useCompanyNames } from './companies';
import { formatUtcDate } from './dateFormatters';
import { runToOpen } from './symbolSort';
import { useSymbols } from './useSymbols';

const MAX_SYMBOLS = 3;
const MAX_COMPANIES = 5;

interface Option {
  ticker: string;
  name: string;
  /** Exchange of a company, or the date of a saved run. */
  detail: string;
  /** Set when the option opens a saved run; without it, the option fills the box. */
  runId?: string;
}

const NONE: Option[] = [];

/** Matches in the user's symbols, then companies: a ticker typed in full, tickers that start with the text, names. */
function search(
  text: string,
  symbols: readonly ResearchSymbol[],
  companies: readonly Company[],
  names: ReadonlyMap<string, string>,
) {
  const best = <T,>(items: readonly T[], rank: (item: T) => ReturnType<typeof matchRank>, max: number) => {
    const ranked: T[][] = [[], [], []];
    for (const item of items) {
      const r = rank(item);
      if (r !== null) ranked[r].push(item);
    }
    return { items: ranked.flat().slice(0, max), exact: ranked[0].length > 0 };
  };
  const mine = best(symbols, (s) => matchRank([s.symbol], names.get(s.symbol) ?? '', text), MAX_SYMBOLS);
  const listed = best(companies, ([ticker, name, , , , others]) => matchRank([ticker, ...others], name, text), MAX_COMPANIES);
  return {
    knownTicker: mine.exact || listed.exact,
    runs: mine.items.map((s): Option => ({
      ticker: s.symbol,
      name: names.get(s.symbol) ?? '',
      detail: s.completed?.as_of ? formatUtcDate(s.completed.as_of) : s.newest.workflow_status,
      runId: runToOpen(s),
    })),
    companies: listed.items.map((c): Option => ({ ticker: tickerFor(c, text), name: c[1], detail: c[2] })),
  };
}

/**
 * The research search box: a ticker to run, with suggestions for tickers and company names. A
 * suggestion opens a saved run or fills the box; none of them starts a run.
 */
export default function SymbolSearch({
  id,
  value,
  onChange,
  valid,
  ownerId,
  onOpenRun,
  inputRef,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** Whether the text can be run as a ticker. */
  valid: boolean;
  ownerId: string | null;
  onOpenRun: (runId: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const listId = useId();
  // The lists load with the first use of the box, not with every report.
  const [used, setUsed] = useState(false);
  const [open, setOpen] = useState(false);
  const [moved, setMoved] = useState<number | null>(null);
  const { data: symbols } = useSymbols(ownerId, { enabled: used });
  const companies = useCompanies(used).data?.companies;
  const names = useCompanyNames(companies);

  const text = value.trim().toLowerCase();
  const found = useMemo(
    () => (open && text ? search(text, symbols ?? [], companies ?? [], names) : null),
    [open, text, symbols, companies, names],
  );
  const options = found ? [...found.runs, ...found.companies] : NONE;
  // Enter runs what was typed, unless that reads as a company's name: a whole word of one ("ford"),
  // or longer than the tickers of funds, which the company list does not have ("micro", not "spy").
  const named = (o: Option) => ` ${o.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `.includes(` ${text} `);
  const unknown = !found?.knownTicker;
  const suggested = !valid || (unknown && text.length > 4) ? 0 : unknown ? options.findIndex(named) : -1;
  const active = Math.min(moved ?? suggested, options.length - 1);

  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      if ((e.target as Element).closest?.('input, textarea, select, [contenteditable]')) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [inputRef]);

  const pick = ({ ticker, runId }: Option) => {
    setOpen(false);
    onChange(runId ? '' : ticker);
    if (runId) onOpenRun(runId);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setMoved(null);
      } else if (options.length > 0) {
        const next = e.key === 'ArrowDown' ? active + 1 : active < 0 ? options.length - 1 : active - 1;
        // One step past either end is the box itself, where Enter runs the text.
        setMoved(next >= options.length ? -1 : next);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    } else if (e.key === 'Enter') {
      if (options[active]) {
        e.preventDefault();
        pick(options[active]);
      } else setOpen(false);
    }
  };

  const group = (title: string, items: Option[], from: number) =>
    items.length > 0 && (
      <div role="group" aria-labelledby={`${listId}-${from}-title`}>
        <div
          id={`${listId}-${from}-title`}
          className="px-3 pt-2 pb-1 font-label text-[10px] uppercase tracking-widest text-outline"
        >
          {title}
        </div>
        {items.map((option, i) => (
          <div
            key={option.ticker}
            id={`${listId}-${from + i}`}
            role="option"
            aria-selected={from + i === active}
            onClick={() => pick(option)}
            className={`flex items-center gap-3 px-3 h-9 cursor-pointer font-label text-xs hover:bg-surface-container-highest ${
              from + i === active ? 'bg-surface-container-highest' : ''
            }`}
          >
            <span className="w-14 shrink-0 text-[13px] font-bold text-on-surface">{option.ticker}</span>
            <span className="flex-1 min-w-0 truncate text-on-surface-variant">{option.name}</span>
            <span className="shrink-0 text-[10px] text-outline">{option.detail}</span>
          </div>
        ))}
      </div>
    );

  return (
    <div className="relative basis-full sm:basis-0 sm:grow min-w-48 sm:max-w-80">
      <div className="flex items-center bg-surface-container-low border border-outline-variant focus-within:border-primary transition-colors">
        <input
          id={id}
          ref={inputRef}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={options.length > 0}
          aria-controls={options.length > 0 ? listId : undefined}
          aria-activedescendant={options[active] ? `${listId}-${active}` : undefined}
          aria-keyshortcuts="/"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onFocus={() => setUsed(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          onChange={(e) => {
            setOpen(true);
            setMoved(null);
            onChange(e.target.value);
          }}
          placeholder="e.g. AAPL or Apple"
          className="w-full min-w-0 bg-transparent border-none focus:outline-none focus:ring-0 text-on-surface font-label text-sm px-3 h-9 placeholder:text-outline"
        />
        {!value && (
          <kbd
            aria-hidden="true"
            title="Press / to search"
            className="hidden lg:block absolute right-2 px-1.5 border border-outline-variant font-label text-[10px] text-outline"
          >
            /
          </kbd>
        )}
      </div>
      {options.length > 0 && found && (
        <div
          id={listId}
          role="listbox"
          aria-label="Suggestions"
          // Keeps the focus, and so the list, while an option is pressed.
          onMouseDown={(e) => e.preventDefault()}
          className="absolute z-30 left-0 top-full mt-1 pb-1 w-full sm:w-md bg-surface-container border border-outline-variant"
        >
          {group('Open your last run', found.runs, 0)}
          {group('Choose a company to research', found.companies, found.runs.length)}
        </div>
      )}
    </div>
  );
}
