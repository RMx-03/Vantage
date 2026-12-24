import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { ResearchRun } from '../../types/research';
import { QualityDot, SignedValue, StatusChip } from '../../components/ui';
import { formatUtcDate } from './dateFormatters';
import { qualityWord } from './qualityStyles';
import { formatMetricValue } from './report/formatMetric';

const MAX_ROWS = 10;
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

interface Row {
  symbol: string;
  newest: ResearchRun;
  /** The newest succeeded run, whose values and date the row shows. */
  shown: ResearchRun | null;
}

/** One row per symbol, in the order of each symbol's newest run (`runs` is newest first). */
function symbolRows(runs: readonly ResearchRun[]): Row[] {
  const rows = new Map<string, Row>();
  for (const run of runs) {
    const row = rows.get(run.symbol) ?? { symbol: run.symbol, newest: run, shown: null };
    if (!row.shown && run.workflow_status === 'succeeded') row.shown = run;
    rows.set(run.symbol, row);
  }
  return [...rows.values()].slice(0, MAX_ROWS);
}

function RowStatus({ newest, shown }: Row) {
  if (newest === shown) return <StatusChip status={shown.research_status} />;
  return (
    <StatusChip
      status={newest.workflow_status === 'failed' ? 'failed' : 'unknown'}
      label={shown ? `newer run ${newest.workflow_status}` : newest.workflow_status}
    />
  );
}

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

function Return({ run, metricKey }: { run: ResearchRun | null; metricKey: string }) {
  const metric = run?.metrics.find((m) => m.key === metricKey);
  const value = metric?.value ?? null;
  return (
    <Cell missing={value === null} quality={metric?.quality}>
      <SignedValue value={value} formatted={formatMetricValue(value, 'ratio')} />
    </Cell>
  );
}

/** The research page before a run is open: the user's own symbols, with values from their saved runs. */
export default function SymbolBoard({
  runs,
  loading,
  error,
  onRetry,
  onPickExample,
  onOpened,
}: {
  /** The owner's runs, newest first. */
  runs: readonly ResearchRun[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onPickExample: (symbol: string) => void;
  /** Called when a row opens its run, since the row that held focus is about to go. */
  onOpened: () => void;
}) {
  const navigate = useNavigate();
  const rows = symbolRows(runs);

  const table = (
    <table className="w-full border-collapse">
      <thead className="sticky top-0 bg-surface-container-low">
        <tr className="font-label text-[10px] uppercase tracking-widest text-outline">
          <th scope="col" className={`text-left h-8 font-medium ${PAD}`}>
            Symbol
          </th>
          <th scope="col" className={`text-right font-medium ${PAD}`}>
            Close
            <span className="@4xl:hidden"> · 1D</span>
          </th>
          {RETURNS.map(([key, heading]) => (
            <th key={key} scope="col" className={`text-right font-medium ${PAD} ${WIDE_ONLY}`}>
              {heading}
            </th>
          ))}
          <th scope="col" className={`text-right font-medium ${PAD} ${WIDE_ONLY}`}>
            As of
          </th>
          <th scope="col" className={`text-right font-medium ${PAD}`}>
            Status
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const { symbol, newest, shown } = row;
          const path = `/app/research/${(shown ?? newest).run_id}`;
          const close = shown?.last_close ?? null;
          const asOf = shown?.as_of ? formatUtcDate(shown.as_of) : '—';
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
                <Cell missing={close === null} quality={shown?.data_quality?.prices}>
                  {formatMetricValue(close, 'usd')}
                </Cell>
                <span className="block @4xl:hidden text-[11px] font-normal">
                  <Return run={shown} metricKey={RETURNS[0][0]} />
                </span>
              </td>
              {RETURNS.map(([key]) => (
                <td key={key} className={`text-right ${PAD} ${WIDE_ONLY}`}>
                  <Return run={shown} metricKey={key} />
                </td>
              ))}
              <td className={`text-right text-on-surface-variant ${PAD} ${WIDE_ONLY}`}>{asOf}</td>
              <td className={`text-right whitespace-normal @4xl:whitespace-nowrap ${PAD}`}>
                <RowStatus {...row} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  let body: ReactNode;
  if (rows.length > 0) body = table;
  else if (loading) {
    body = (
      <div className="p-3 flex flex-col gap-2 animate-pulse">
        <span className="sr-only">Loading your saved runs…</span>
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-9 bg-surface-container-high" />
        ))}
      </div>
    );
  } else if (error) {
    body = (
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
  } else {
    body = (
      <div className="p-6 flex flex-col gap-4 text-sm text-on-surface-variant">
        <p>Enter a US equity symbol above to begin an EOD research run. Each symbol you research is listed here.</p>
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

  return (
    <section
      aria-labelledby="symbol-board-title"
      className="flex flex-col shrink-0 max-h-[45%] bg-surface-container-low border border-outline-variant min-w-0"
    >
      <div className="flex items-center justify-between gap-2 px-3 h-9 shrink-0 border-b border-outline-variant/40">
        <h1
          id="symbol-board-title"
          className="font-headline text-[11px] font-bold uppercase tracking-widest text-primary whitespace-nowrap"
        >
          Your symbols
        </h1>
        {rows.length > 0 && (
          <p className="text-[10px] font-label text-outline truncate">From your saved runs, not live prices</p>
        )}
      </div>
      <div className="@container min-h-0 overflow-auto">{body}</div>
    </section>
  );
}
