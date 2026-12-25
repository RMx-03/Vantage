import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { bestMatches, matchRank, suggestedOption, tickerFor, useCompanies, useCompanyNames } from '../research/companies';
import { useSymbols } from '../research/useSymbols';
import ChipBox from './ChipBox';
import { isTicker, symbolList } from './specBuilder';
import { useSettleOnLeave } from './useSettleOnLeave';

const MAX_OPTIONS = 6;
const MAX_QUICK = 5;

interface Option {
  ticker: string;
  name: string;
  detail: string;
}
const NONE: Option[] = [];

/**
 * The tickers of an experiment, kept as one text ("AAPL MSFT"). Enter, a comma or leaving the box
 * adds what was typed: a ticker, several of them, or the suggestion marked under it.
 */
export default function SymbolPicker({
  id,
  value,
  onChange,
  ownerId,
  invalid,
  describedBy,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  ownerId: string | null;
  invalid: boolean;
  describedBy?: string;
}) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  // The company list loads with the first use of the box.
  const [used, setUsed] = useState(false);
  const [open, setOpen] = useState(false);
  const [moved, setMoved] = useState<number | null>(null);
  const { data: symbols } = useSymbols(ownerId, { enabled: true });
  const companies = useCompanies(used).data?.companies;
  const names = useCompanyNames(companies);

  const chosen = useMemo(() => symbolList(value), [value]);
  const query = text.trim().toLowerCase();
  const found = useMemo(() => {
    if (!open || !query) return null;
    const own = bestMatches(symbols ?? [], (s) => matchRank([s.symbol], names.get(s.symbol) ?? '', query), Infinity);
    const listed = bestMatches(
      companies ?? [],
      ([ticker, name, , , , others]) => matchRank([ticker, ...others], name, query),
      MAX_OPTIONS + chosen.length,
    );
    const options = new Map<string, Option>();
    for (const { symbol } of own.items)
      options.set(symbol, { ticker: symbol, name: names.get(symbol) ?? '', detail: 'Your symbols' });
    for (const company of listed.items) {
      const ticker = tickerFor(company, query);
      if (!options.has(ticker)) options.set(ticker, { ticker, name: company[1], detail: company[2] });
    }
    return {
      known: own.exact || listed.exact,
      options: [...options.values()].filter((o) => !chosen.includes(o.ticker)).slice(0, MAX_OPTIONS),
    };
  }, [open, query, symbols, companies, names, chosen]);
  const options = found?.options ?? NONE;
  const suggested = suggestedOption(options, query, {
    valid: symbolList(text).every(isTicker),
    known: Boolean(found?.known),
  });
  const active = Math.min(moved ?? suggested, options.length - 1);

  const add = (tickers: string[]) => {
    const next = [...new Set([...chosen, ...tickers])];
    if (next.length > chosen.length) onChange(next.join(' '));
    setText('');
    setOpen(false);
    setMoved(null);
  };
  /** Adds the marked option, or else the text as it stands. */
  const settle = () => add(options[active] ? [options[active].ticker] : symbolList(text));
  const leave = useSettleOnLeave(settle);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setMoved(null);
      } else if (options.length > 0) {
        const next = e.key === 'ArrowDown' ? active + 1 : active < 0 ? options.length - 1 : active - 1;
        // One step past either end is the box itself, where Enter adds the text.
        setMoved(next >= options.length ? -1 : next);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    } else if (e.key === 'Enter' || (e.key === ',' && query)) {
      e.preventDefault();
      if (query) settle();
    } else if (e.key === 'Backspace' && !text && chosen.length > 0) {
      onChange(chosen.slice(0, -1).join(' '));
    }
  };

  const quick = (symbols ?? []).map((s) => s.symbol).filter((s) => !chosen.includes(s)).slice(0, MAX_QUICK);

  return (
    <>
      <ChipBox
        chips={chosen.map((ticker) => ({ text: ticker, title: names.get(ticker), bad: !isTicker(ticker) }))}
        onRemove={(index) => onChange(chosen.filter((_, i) => i !== index).join(' '))}
        invalid={invalid}
      >
        <input
          id={id}
          ref={input}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={options.length > 0}
          aria-controls={options.length > 0 ? listId : undefined}
          aria-activedescendant={options[active] ? `${listId}-${active}` : undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          autoComplete="off"
          spellCheck={false}
          value={text}
          placeholder={chosen.length > 0 ? 'Add another' : 'Add a ticker or company, or paste a list'}
          onFocus={() => setUsed(true)}
          onBlur={leave}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData('text').trim();
            // Tickers come in capitals or one per line; anything else may be a company's name.
            if (!/[\s,;]/.test(pasted) || (/[a-z]/.test(pasted) && !pasted.includes('\n'))) return;
            e.preventDefault();
            add(symbolList(pasted));
          }}
          onKeyDown={onKeyDown}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setMoved(null);
          }}
          className="flex-1 min-w-32 h-6.5 px-1 bg-transparent border-none focus:outline-none font-label text-[13px] text-on-surface placeholder:text-outline"
        />
        {options.length > 0 && (
          <div
            id={listId}
            role="listbox"
            aria-label="Suggestions"
            // Keeps the focus, and so the list, while an option is pressed.
            onMouseDown={(e) => e.preventDefault()}
            className="absolute z-30 -left-px top-full mt-1 py-1 w-[calc(100%+2px)] sm:w-md bg-surface-container border border-outline-variant cursor-default"
          >
            {options.map(({ ticker, name, detail }, i) => (
              <div
                key={ticker}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onClick={() => add([ticker])}
                className={`flex items-center gap-3 px-3 h-9 cursor-pointer font-label text-xs hover:bg-surface-container-highest ${
                  i === active ? 'bg-surface-container-highest' : ''
                }`}
              >
                <span className="w-14 shrink-0 text-[13px] font-bold text-on-surface">{ticker}</span>
                <span className="flex-1 min-w-0 truncate text-on-surface-variant">{name}</span>
                <span className="shrink-0 text-[10px] text-outline">{detail}</span>
              </div>
            ))}
          </div>
        )}
      </ChipBox>
      {quick.length > 0 && (
        <div role="group" aria-label="From your symbols" className="flex flex-wrap items-center gap-1.5">
          <span aria-hidden="true" className="font-label text-[10px] text-outline">
            From your symbols
          </span>
          {quick.map((ticker) => (
            <button
              key={ticker}
              type="button"
              aria-label={`Add ${ticker}`}
              onClick={(e) => {
                add([ticker]);
                // The button goes with its symbol: a key press (no click count) needs a new place for the focus.
                if (e.detail === 0) input.current?.focus();
              }}
              className="h-6 px-2 border border-dashed border-outline-variant font-label text-[11px] text-on-surface-variant hover:border-outline hover:text-on-surface transition-colors"
            >
              + {ticker}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
