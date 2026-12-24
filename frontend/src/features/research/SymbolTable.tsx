import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { ResearchSymbol } from '../../types/research';
import { QualityDot, SignedValue, StatusChip } from '../../components/ui';
import { formatUtcDate } from './dateFormatters';
import { qualityWord } from './qualityStyles';
import { formatMetricValue } from './report/formatMetric';
import { runToOpen, statusOf, type SortKey, type SymbolSort } from './symbolSort';

const EXAMPLES = ['AAPL', 'MSFT', 'NVDA'];

/** The return columns; a narrow table shows only the first, under the close. */
const RETURNS: [key: string, heading: string][] = [
  ['return_1_session', '1D'],
  ['return_5_sessions', '5D'],
  ['return_20_sessions', '20D'],
  ['excess_return_20_vs_spy', 'vs SPY 20D'],
];
// By the table's own width, since the sidebar takes a share of the window.
const WIDE_ONLY = 'hidden @4xl:table-cell';
const PAD = 'px-1.5 @4xl:px-3';

/** A value with its quality in words when it is not fresh; a missing one is a dash, never zero. */
function Cell({ missing, quality, children }: { missing: boolean; quality?: string; children: ReactNode }) {
  if (missing) {
    return (
      <span className="text-outline">
        <span aria-hidden="true">—</span>
        <span className="sr-only">Unavailable</span>
      </span>
    );
  }
  const word = quality && qualityWord(quality);
  return (
    <>
      {word && (
        <span className="mr-1.5 inline-flex items-center gap-1 text-[10px] font-normal text-outline">
          <QualityDot quality={quality} label="Quality" />
          <span aria-hidden="true">{word}</span>
        </span>
      )}
      {children}
    </>
  );
}

function Return({ run, metricKey }: { run: ResearchSymbol['completed']; metricKey: string }) {
  const metric = run?.returns.find((m) => m.key === metricKey);
  const value = metric?.value ?? null;
  return (
    <Cell missing={value === null} quality={metric?.quality}>
      <SignedValue value={value} formatted={formatMetricValue(value, 'ratio')} />
    </Cell>
  );
}

/**
 * One row per symbol, with the values of its newest completed run. With `onSort`, the headings
 * sort and the run counts show. No sorting by returns: they come from different dates.
 */
export function SymbolTable({
  symbols,
  onOpened,
  sort,
  onSort,
}: {
  symbols: readonly ResearchSymbol[];
  /** Called when a row opens its run, since the row that held focus is about to go. */
  onOpened: () => void;
  sort?: SymbolSort | null;
  onSort?: (key: SortKey) => void;
}) {
  const navigate = useNavigate();
  const heading = (key: SortKey, label: string, className: string) => {
    const direction = sort?.key === key ? sort.direction : undefined;
    return (
      <th
        scope="col"
        aria-sort={direction && (direction === 'asc' ? 'ascending' : 'descending')}
        className={`font-medium ${PAD} ${className}`}
      >
        {onSort ? (
          <button
            type="button"
            onClick={() => onSort(key)}
            className={`h-8 uppercase tracking-widest hover:text-on-surface ${direction ? 'text-on-surface' : ''}`}
          >
            {label}
            <span aria-hidden="true">{direction ? (direction === 'asc' ? ' ↑' : ' ↓') : ''}</span>
          </button>
        ) : (
          label
        )}
      </th>
    );
  };

  return (
    <table className="w-full border-collapse">
      <thead className="sticky top-0 bg-surface-container-low">
        <tr className="h-8 font-label text-[10px] uppercase tracking-widest text-outline">
          {heading('symbol', 'Symbol', 'text-left')}
          <th scope="col" className={`text-right font-medium ${PAD}`}>
            Close
            <span className="@4xl:hidden"> · 1D</span>
          </th>
          {RETURNS.map(([key, label]) => (
            <th key={key} scope="col" className={`text-right font-medium ${PAD} ${WIDE_ONLY}`}>
              {label}
            </th>
          ))}
          {heading('date', 'As of', `text-right ${WIDE_ONLY}`)}
          {onSort && heading('runs', 'Runs', `text-right ${WIDE_ONLY}`)}
          {heading('status', 'Status', 'text-right')}
        </tr>
      </thead>
      <tbody>
        {symbols.map((item) => {
          const { symbol, run_count, completed } = item;
          const path = `/app/research/${runToOpen(item)}`;
          const close = completed?.last_close ?? null;
          const asOf = completed?.as_of ? formatUtcDate(completed.as_of) : '—';
          return (
            <tr
              key={symbol}
              // The whole row opens the run; the link inside it handles its own clicks.
              onClick={(e) => {
                if ((e.target as Element).closest('a')) return;
                navigate(path);
                onOpened();
              }}
              className="h-11 cursor-pointer border-t border-outline-variant/15 hover:bg-surface-container-highest transition-colors font-label text-[13px] tabular-nums whitespace-nowrap"
            >
              <th scope="row" className={`text-left font-bold text-on-surface ${PAD}`}>
                <Link to={path} onClick={onOpened} className="hover:underline">
                  {symbol}
                </Link>
                <span className="block @4xl:hidden text-[10px] font-normal text-outline">{asOf}</span>
              </th>
              <td className={`text-right font-bold text-on-surface ${PAD}`}>
                <Cell missing={close === null} quality={completed?.price_quality ?? undefined}>
                  {formatMetricValue(close, 'usd')}
                </Cell>
                <span className="block @4xl:hidden text-[11px] font-normal">
                  <Return run={completed} metricKey={RETURNS[0][0]} />
                </span>
              </td>
              {RETURNS.map(([key]) => (
                <td key={key} className={`text-right ${PAD} ${WIDE_ONLY}`}>
                  <Return run={completed} metricKey={key} />
                </td>
              ))}
              <td className={`text-right text-on-surface-variant ${PAD} ${WIDE_ONLY}`}>{asOf}</td>
              {onSort && <td className={`text-right text-on-surface-variant ${PAD} ${WIDE_ONLY}`}>{run_count}</td>}
              <td className={`text-right whitespace-normal @4xl:whitespace-nowrap ${PAD}`}>
                <StatusChip {...statusOf(item)} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** What stands in the table's place while there is no symbol to list. */
export function NoSymbols({
  loading,
  error,
  onRetry,
  onPickExample,
}: {
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onPickExample: (symbol: string) => void;
}) {
  if (loading) {
    return (
      <div className="p-3 flex flex-col gap-2 animate-pulse">
        <span className="sr-only">Loading your saved runs…</span>
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-9 bg-surface-container-high" />
        ))}
      </div>
    );
  }
  if (error) {
    return (
      <div role="alert" className="p-6 text-sm text-error">
        <p>Your saved runs could not be loaded.</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 px-4 py-2 bg-surface-container hover:bg-surface-container-highest text-on-surface text-xs font-bold font-label uppercase tracking-widest border border-outline-variant transition-colors"
        >
          Try again
        </button>
      </div>
    );
  }
  return (
    <div className="p-6 flex flex-col gap-4 text-sm text-on-surface-variant">
      <p>Enter a US ticker or company above to begin an EOD research run. Each symbol you research is listed here.</p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-outline">Examples:</span>
        {EXAMPLES.map((symbol) => (
          <button
            key={symbol}
            type="button"
            onClick={() => onPickExample(symbol)}
            className="px-3 h-9 font-label text-xs text-on-surface border border-outline-variant hover:border-outline transition-colors"
          >
            {symbol}
          </button>
        ))}
      </div>
    </div>
  );
}
