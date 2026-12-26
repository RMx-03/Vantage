import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { listResearchRuns } from '../../api/researchRuns';
import { useAuth } from '../../context/AuthContext';
import { formatRunDay, formatRunTime, formatShortUtcDate, formatUtcDate } from './dateFormatters';
import { formatMetricValue } from './report/formatMetric';
import { Cell } from './SymbolTable';
import { StatusChip } from '../../components/ui';

const PAD = 'px-2 first:pl-3 last:pr-3';
// A phone has no room for the close beside the status.
const WIDE_ONLY = 'max-sm:hidden';
/** How long the typing rests before the server is asked. */
const PAUSE_MS = 300;

interface ResearchHistoryProps {
  /** Set when the list is in a side panel (see usePanel): closes it. */
  onClose?: () => void;
}

export default function ResearchHistory({
  onClose,
}: ResearchHistoryProps = {}) {
  const { runId } = useParams<{ runId?: string }>();
  const { user } = useAuth();
  const ownerId = user?.id ?? null;

  const [filter, setFilter] = useState('');
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSettled(filter), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [filter]);
  // An emptied filter shows every run at once.
  const symbol = filter && settled;

  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    isError,
    error,
    refetch,
  } = useInfiniteQuery({
    // Scoped to the owner so one user's history can never be read from the
    // cache by the next user signed into the same browser session. Without a
    // filter, the key is the one the report reads its previous runs from.
    queryKey: symbol ? ['research-runs', ownerId, 'filter', symbol] : ['research-runs', ownerId],
    queryFn: ({ pageParam }) => listResearchRuns(pageParam, symbol || undefined),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: ownerId !== null,
    staleTime: 30_000,
  });

  const runs = data?.pages.flatMap((page) => page.items) ?? [];

  if (!filter && data && runs.length === 0) {
    return <p className="p-6 text-sm text-on-surface-variant">No previous research runs found.</p>;
  }

  let body: ReactNode;
  if (ownerId === null || isLoading) {
    body = (
      <div className="p-3 flex flex-col gap-2 animate-pulse">
        <span className="sr-only">Loading research history...</span>
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-9 bg-surface-container-high" />
        ))}
      </div>
    );
  } else if (isError) {
    body = (
      <div role="alert" className="p-6 text-sm text-error">
        <p>Failed to load research history.</p>
        <p className="mt-1 text-xs">
          {error instanceof Error ? error.message : 'An error occurred while fetching runs.'}
        </p>
        <button
          type="button"
          onClick={() => refetch()}
          className="mt-3 px-4 py-2 bg-surface-container hover:bg-surface-container-highest text-on-surface text-xs font-bold font-label uppercase tracking-widest border border-outline-variant transition-colors"
        >
          Try again
        </button>
      </div>
    );
  } else if (runs.length === 0) {
    body = (
      <p role="status" className="p-6 text-sm text-on-surface-variant">
        No runs of a symbol starting with {symbol}.
      </p>
    );
  } else {
    body = (
      <>
        <table className="w-full border-collapse font-label tabular-nums whitespace-nowrap">
          {/* Above the rows, whose links cover them. */}
          <thead className="sticky top-9 z-10 bg-surface-container-low">
            <tr className="h-8 text-[10px] uppercase tracking-widest text-outline">
              <th scope="col" className={`text-left font-medium ${PAD}`}>Symbol</th>
              <th scope="col" className={`text-right font-medium ${PAD}`}>Ran</th>
              <th scope="col" className={`text-right font-medium ${PAD}`}>As of</th>
              <th scope="col" className={`text-right font-medium ${PAD} ${WIDE_ONLY}`}>Close</th>
              <th scope="col" className={`text-right font-medium ${PAD}`}>Status</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run, i) => {
              const day = formatRunDay(run.created_at);
              const time = formatRunTime(run.created_at);
              const close = run.last_close ?? null;
              const isSelected = runId === run.run_id;
              return (
                <Fragment key={run.run_id}>
                  {(i === 0 || formatRunDay(runs[i - 1].created_at) !== day) && (
                    <tr className="h-7 border-t border-outline-variant/40 bg-surface-container">
                      <th scope="colgroup" colSpan={5} className="px-3 text-left text-[11px] font-medium text-on-surface-variant">
                        {day}
                      </th>
                    </tr>
                  )}
                  <tr
                    className={`relative h-9 border-t border-outline-variant/15 text-xs text-on-surface-variant transition-colors ${
                      isSelected ? 'bg-surface-container-highest' : 'hover:bg-surface-container-highest'
                    }`}
                  >
                    <th scope="row" className={`text-left text-[13px] font-bold text-on-surface ${PAD}`}>
                      <Link
                        to={`/app/research/${run.run_id}`}
                        // In a panel the run takes the panel's history entry, so Back returns to the page
                        // under it; the run already on that page only closes the panel.
                        replace={Boolean(onClose)}
                        onClick={(e) => {
                          if (!onClose || !isSelected || e.ctrlKey || e.metaKey || e.shiftKey) return;
                          e.preventDefault();
                          onClose();
                        }}
                        aria-label={`${run.symbol} - ${run.as_of ? formatUtcDate(run.as_of) : 'no as-of date'}, ran ${day} ${time}`}
                        aria-current={isSelected ? 'true' : undefined}
                        // The link covers its whole row.
                        className={`after:absolute after:inset-0 focus:outline-none focus-visible:after:ring-1 focus-visible:after:ring-inset focus-visible:after:ring-primary ${
                          isSelected ? 'before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-primary' : ''
                        }`}
                      >
                        {run.symbol}
                      </Link>
                    </th>
                    <td className={`text-right ${PAD}`}>{time}</td>
                    <td className={`text-right ${PAD}`}>
                      <Cell missing={!run.as_of}>{run.as_of && formatShortUtcDate(run.as_of)}</Cell>
                    </td>
                    <td className={`text-right font-bold text-on-surface ${PAD} ${WIDE_ONLY}`}>
                      <Cell missing={close === null} quality={run.data_quality?.prices}>
                        {formatMetricValue(close, 'usd')}
                      </Cell>
                    </td>
                    <td className={`text-right ${PAD}`}>
                      <StatusChip
                        status={run.research_status ?? (run.workflow_status === 'failed' ? 'failed' : 'unknown')}
                        label={run.research_status ? undefined : run.workflow_status}
                      />
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>

        {hasNextPage && (
          <button
            type="button"
            onClick={() => fetchNextPage()}
            disabled={isFetchingNextPage}
            className="w-full h-9 border-t border-outline-variant/40 font-label text-[11px] uppercase tracking-widest text-on-surface-variant hover:bg-surface-container-highest hover:text-on-surface transition-colors disabled:opacity-50"
          >
            {isFetchingNextPage ? 'Loading more...' : 'Load more'}
          </button>
        )}
      </>
    );
  }

  return (
    <>
      <div className="sticky top-0 z-10 flex items-center h-9 px-1 border-b border-outline-variant/40 bg-surface-container-low">
        <input
          type="search"
          aria-label="Filter runs by symbol"
          placeholder="Filter by symbol"
          maxLength={10}
          value={filter}
          // Only what a symbol can hold: the server refuses anything else.
          onChange={(e) => setFilter(e.target.value.toUpperCase().replace(/[^A-Z0-9.]/g, ''))}
          className="w-full h-7 px-2 bg-surface-container border border-outline-variant focus:border-primary focus:outline-none font-label text-xs text-on-surface placeholder:text-outline transition-colors"
        />
      </div>
      {body}
    </>
  );
}
