import { useState, useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient, useInfiniteQuery } from '@tanstack/react-query';
import { Link, Navigate, useNavigate, useNavigationType, useParams, useLocation } from 'react-router-dom';
import { createResearchRun, listResearchRuns, getResearchRun } from '../../api/researchRuns';
import { useAuth } from '../../context/AuthContext';
import type { ReportMode, ResearchRun } from '../../types/research';
import ResearchResult from './ResearchResult';
import RunningPanel from './RunningPanel';
import { isPollingExhausted, runPollInterval } from './runPolling';
import ResearchHistory from './ResearchHistory';
import ResearchError from './ResearchError';
import SymbolSearchForm from './SymbolSearchForm';
import ResearchStatusStrip from './ResearchStatusStrip';
import { recentSymbols } from './runChrome';
import Breadcrumb from '../../components/nav/Breadcrumb';
import NewLink from '../../components/nav/NewLink';
import { Drawer } from '../../components/ui';
import { formatUtcDate } from './dateFormatters';
import { lazy, Suspense } from 'react';
import { reportModesEnabled } from '../../lib/flags';
import { isReportMode } from '../../lib/displayPreferences';
import {
  CREATED_RUNS,
  LAST_RESEARCH_PATH as LAST_PATH,
  SESSION_REPORT_MODE,
  forgetLastRun,
  type HomeList,
} from '../../lib/tabState';
import { usePanel } from '../../lib/usePanel';
import { useNewResearch } from './useNewResearch';
import { readSession, useSessionValue, writeSession } from '../../lib/sessionState';
import ReportLoadBoundary from './report/ReportLoadBoundary';
import WorkspaceBar from './report/WorkspaceBar';
import SymbolBoard from './SymbolBoard';
import { useSymbols } from './useSymbols';
import CompanyList from './CompanyList';
import CompanyPage from './company/CompanyPage';
import type { ListSize } from './ListBox';

// Lazy, so the flagged report's panels stay out of the entry chunk flag-off users load.
const FlaggedReport = lazy(() => import('./report/FlaggedReport'));

const loadingLine = (
  <p role="status" className="h-9 flex items-center text-outline text-xs font-label uppercase tracking-[0.2em] animate-pulse">
    Loading research run...
  </p>
);

/** The addresses that show one of the home lists at full size. */
const FULL_SIZE: Record<string, HomeList | undefined> = {
  '/app/research/symbols': 'symbols',
  '/app/research/companies': 'companies',
};
const LIST_TITLE: Record<HomeList, string> = { symbols: 'Your symbols', companies: 'US-listed companies' };

const SYMBOL_PATTERN = /^[A-Z][A-Z0-9.]{0,9}$/;

export default function ResearchWorkspace() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const ownerId = user?.id ?? null;
  const prevOwnerRef = useRef(user?.id);

  useEffect(() => {
    if (prevOwnerRef.current !== undefined && prevOwnerRef.current !== user?.id) {
      navigate('/app/research', { replace: true });
    }
    prevOwnerRef.current = user?.id;
  }, [user?.id, navigate]);

  // Remounting on owner change is what guarantees that no run, error or input
  // a previous owner produced can survive into the next owner's session.
  return (
    <OwnerWorkspace key={ownerId ?? 'signed-out'} ownerId={ownerId} />
  );
}

function OwnerWorkspace({ ownerId }: { ownerId: string | null }) {
  const [symbolInput, setSymbolInput] = useState('');
  const { runId, symbol: symbolParam } = useParams<{ runId?: string; symbol?: string }>();
  // The bare route is home. Arriving there from outside research (Research from Settings or the
  // Workbench) reopens the run this tab left open; from a run it shows home. So the target is
  // decided once, as this workspace mounts, and rendered by it, so that a pending run and the
  // session's choices survive the hop. Home marks its own history entry (state.blank): Back,
  // Forward and reload onto it always show home.
  const { pathname, search, state: navState, key: locationKey } = useLocation();
  const entryState = navState as { focusSearch?: boolean; blank?: boolean; panel?: string } | null;
  const blankRequested = entryState?.focusSearch === true;
  const fullList = reportModesEnabled() ? FULL_SIZE[pathname] : undefined;
  const companySymbol = reportModesEnabled() ? symbolParam?.toUpperCase() : undefined;
  const [redirectTo, setRedirectTo] = useState(() => {
    if (runId || fullList || symbolParam || entryState?.blank) return undefined;
    const path = readSession<string>(LAST_PATH, ownerId);
    return path?.startsWith('/app/research/') ? path : undefined;
  });
  const createdRuns = useSessionValue<string[]>(CREATED_RUNS, ownerId);
  const historyPanel = usePanel('history');
  // The header's mode choice: it outlives each run's report and the page in this tab, is
  // never saved, and gives way when Settings in this tab saves a mode.
  const storedMode = useSessionValue<ReportMode>(SESSION_REPORT_MODE, ownerId);
  const reportMode = isReportMode(storedMode) ? storedMode : undefined;

  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { signOut, sessionEpoch } = useAuth();
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Where the user is when a run lands, which can be long after the render that started it.
  const panelOpen = Boolean(entryState?.panel);
  const hereRef = useRef({ pathname, panelOpen });
  useEffect(() => {
    hereRef.current = { pathname, panelOpen };
  }, [pathname, panelOpen]);

  const [prevPathname, setPrevPathname] = useState(pathname);
  const [prevLocationKey, setPrevLocationKey] = useState(locationKey);
  const navigationType = useNavigationType();

  const {
    data: routeRun,
    // Tracked so an unchanged poll result still re-renders and refreshes the count.
    dataUpdatedAt: routeRunUpdatedAt,
    isLoading: isRouteRunLoading,
    isError: isRouteRunError,
    error: routeRunError,
    refetch: refetchRouteRun,
  } = useQuery({
    queryKey: ['research-run', ownerId, runId],
    queryFn: () => getResearchRun(runId!),
    enabled: ownerId !== null && Boolean(runId),
    refetchInterval: (query) =>
      runPollInterval(query.state.data, query.state.dataUpdateCount),
  });

  const selectedRun: ResearchRun | null = routeRun ?? null;

  // The run on screen that was seen running here: only its end is news.
  const [seenRunningId, setSeenRunningId] = useState<string | null>(null);
  const running = selectedRun?.workflow_status === 'running';
  if (running && seenRunningId !== selectedRun.run_id) setSeenRunningId(selectedRun.run_id);

  // Only a run that loaded for this owner is remembered: on an owner switch this workspace
  // mounts on the previous owner's URL for a moment, and that path must not be kept.
  const loadedRunId = routeRun?.run_id;
  useEffect(() => {
    if (loadedRunId && loadedRunId === runId) writeSession(LAST_PATH, ownerId, pathname + search);
  }, [loadedRunId, runId, ownerId, pathname, search]);
  // A failed poll while the cached run is still running (for example during a
  // server restart) is expected; the next poll recovers, so keep the panel.
  const pollFailedWhileRunning =
    isRouteRunError && selectedRun?.workflow_status === 'running';
  const showRouteRunError = isRouteRunError && !pollFailedWhileRunning;
  const routeUpdateCount =
    routeRunUpdatedAt >= 0
      ? (queryClient.getQueryState(['research-run', ownerId, runId])?.dataUpdateCount ?? 0)
      : 0;

  // Refresh history once when a run we saw running reaches a terminal status.
  const seenStatusRef = useRef<{ id: string; status: string } | null>(null);
  const routeRunId = routeRun?.run_id;
  const routeRunStatus = routeRun?.workflow_status;
  useEffect(() => {
    if (!routeRunId || !routeRunStatus) return;
    const seen = seenStatusRef.current;
    if (
      seen?.id === routeRunId &&
      seen.status === 'running' &&
      routeRunStatus !== 'running'
    ) {
      void queryClient.invalidateQueries({ queryKey: ['research-runs', ownerId] });
    }
    seenStatusRef.current = { id: routeRunId, status: routeRunStatus };
  }, [routeRunId, routeRunStatus, ownerId, queryClient]);
  const isHistorical = Boolean(runId) && !createdRuns?.includes(runId!);

  // The report compares its run with the previous one from here; the pages without a run list symbols.
  const { data: historyData } = useInfiniteQuery({
    queryKey: ['research-runs', ownerId],
    queryFn: ({ pageParam }) => listResearchRuns(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage?.next_cursor ?? undefined,
    enabled: ownerId !== null && (Boolean(runId) || !reportModesEnabled()),
    staleTime: 30_000,
  });
  const symbolsQuery = useSymbols(ownerId, { enabled: reportModesEnabled() && !runId, live: true });

  const allRuns = historyData?.pages.flatMap((page) => page.items) ?? [];

  const normalizedSymbol = symbolInput.trim().toUpperCase();
  const isValidSymbol = SYMBOL_PATTERN.test(normalizedSymbol);

  const mutation = useMutation({
    mutationFn: (sym: string) => createResearchRun(sym),
    onMutate: () => ({ epoch: sessionEpoch(), startedOn: pathname }),
    onSuccess: (data, _symbol, { epoch, startedOn }) => {
      // Asked of the auth provider, not of this page: a run that lands after the user left the
      // page is still theirs and is kept; one that lands after any owner change (a switch, or a
      // sign-out and back in) belongs to a session that is gone.
      if (sessionEpoch() !== epoch) return;

      const created = readSession<string[]>(CREATED_RUNS, ownerId) ?? [];
      writeSession(CREATED_RUNS, ownerId, [data.run_id, ...created].slice(0, 50));
      queryClient.setQueryData(['research-run', ownerId, data.run_id], data);
      queryClient.invalidateQueries({ queryKey: ['research-runs', ownerId] });
      // Opened only where it was started: a user who moved on finds it in their symbols (the
      // legacy page has none, so there it always opens). Back returns to the page it was started
      // from: an entry of its own, or that of a panel open over the page.
      const here = hereRef.current;
      if (mountedRef.current && (here.pathname === startedOn || !reportModesEnabled())) {
        navigate(`/app/research/${data.run_id}`, { replace: here.panelOpen });
      }
    },
  });
  // The page a run was started from gives way to its progress; any other page stays as it is.
  const starting = mutation.isPending && mutation.context?.startedOn === pathname;

  // New research arrives with an empty search; Back or Forward to that page keep whatever was
  // typed since.
  if (prevLocationKey !== locationKey) {
    setPrevLocationKey(locationKey);
    if (blankRequested && navigationType !== 'POP') setSymbolInput('');
  }
  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    setSeenRunningId(null);
    setRedirectTo(undefined);
    if (mutation.isError) {
      mutation.reset();
    }
  }

  const noRun = !runId && !redirectTo;
  const atHome = noRun && !fullList && !companySymbol;
  useEffect(() => {
    if (noRun) forgetLastRun(ownerId);
  }, [noRun, ownerId]);
  // The mark replaces focusSearch, so coming back to this entry never takes the focus again.
  const unmarked = atHome && !entryState?.blank;
  useEffect(() => {
    if (unmarked) navigate(`${pathname}${search}`, { replace: true, state: { blank: true } });
  }, [unmarked, navigate, pathname, search]);

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!isValidSymbol || mutation.isPending) return;
    mutation.mutate(normalizedSymbol);
  };

  const handleRetry = () => {
    if (mutation.variables) {
      mutation.mutate(mutation.variables);
    }
  };

  // New research arrives with focusSearch: focus the blank search once it shows.
  const searchRef = useRef<HTMLInputElement>(null);
  const focusSearch = !runId && blankRequested;
  useEffect(() => {
    if (focusSearch) searchRef.current?.focus();
  }, [focusSearch, locationKey]);
  const pickSymbol = (symbol: string) => {
    setSymbolInput(symbol);
    searchRef.current?.focus();
  };
  const startNewResearch = useNewResearch();
  const shellRef = useRef<HTMLDivElement>(null);

  const handleSignOutAndAuth = async () => {
    await signOut();
    navigate('/auth');
  };

  if (!runId && redirectTo) return <Navigate to={redirectTo} replace />;

  if (reportModesEnabled()) {
    // The link or row that held the focus goes away with the page it leaves; keep the keyboard at the top of this one.
    const focusPage = () => shellRef.current?.focus({ preventScroll: true });
    const runLabel = selectedRun ? (
      <>
        <Link
          to={`/app/research/companies/${selectedRun.symbol}`}
          onClick={focusPage}
          title={`Open the company page of ${selectedRun.symbol}`}
          className="underline decoration-outline underline-offset-2 hover:decoration-primary"
        >
          {selectedRun.symbol}
        </Link>
        {selectedRun.as_of && ` · ${formatUtcDate(selectedRun.as_of)}`}
      </>
    ) : (
      'Run'
    );
    const newRunState = (
      <>
        {mutation.isPending && (
          <p role="status" className="text-outline text-xs font-label uppercase tracking-[0.2em] animate-pulse">
            Running research analysis for {mutation.variables}...
          </p>
        )}
        {mutation.isError && (
          <ResearchError
            error={mutation.error}
            onRetry={handleRetry}
            onReauth={handleSignOutAndAuth}
            retrying={mutation.isPending}
          />
        )}
      </>
    );
    const research = { label: 'Research', to: '/app/research', onClick: focusPage };
    const companies = { label: 'Companies', to: '/app/research/companies', onClick: focusPage };
    const sizeOf = (list: HomeList): ListSize => (!fullList ? 'half' : fullList === list ? 'full' : 'bar');
    const symbolList = {
      symbols: symbolsQuery.data ?? [],
      loading: symbolsQuery.isPending,
      error: symbolsQuery.isError,
      onRetry: () => void symbolsQuery.refetch(),
      onPickExample: pickSymbol,
      onOpened: focusPage,
    };
    // One bar for every research page, outside everything that changes below it, so it never remounts.
    return (
      <div
        ref={shellRef}
        tabIndex={-1}
        data-home-fit={(noRun && !companySymbol) || undefined}
        className="w-full px-6 flex flex-col gap-3 outline-none data-home-fit:h-full has-[[data-report-fit]]:h-full has-[[data-report-fit]]:min-h-0"
      >
        <Breadcrumb
          path={atHome ? [] : companySymbol ? [research, companies] : [research]}
          current={runId ? runLabel : (companySymbol ?? (fullList ? LIST_TITLE[fullList] : 'Research'))}
          action={<NewLink label="New research" to="/app/research" state={{ focusSearch: true }} />}
        />
        {/* The report replaces the running panel silently, so its arrival is said here. */}
        <p data-testid="run-finished" aria-live="polite" className="sr-only">
          {selectedRun && !running && selectedRun.run_id === seenRunningId &&
            `Research on ${selectedRun.symbol} has finished: ${(selectedRun.research_status ?? selectedRun.workflow_status).replace(/_/g, ' ')}.`}
        </p>
        {/* A company's page has its own Run research. */}
        {!companySymbol && (
          <WorkspaceBar
            value={symbolInput}
            onChange={setSymbolInput}
            onSubmit={handleSubmit}
            submitting={mutation.isPending}
            valid={isValidSymbol}
            ownerId={ownerId}
            onOpenRun={(id) => navigate(`/app/research/${id}`, { replace: id === runId })}
            inputRef={searchRef}
            onViewHistory={historyPanel.show}
          />
        )}
        {/* Keyed on the route, not the loaded run, so opening a run never flashes the symbols. */}
        {!runId && (
          <>
            {newRunState}
            {companySymbol &&
              (SYMBOL_PATTERN.test(companySymbol) ? (
                <CompanyPage
                  symbol={companySymbol}
                  lastRun={symbolsQuery.data && (symbolsQuery.data.find((s) => s.symbol === companySymbol) ?? null)}
                  onRun={() => mutation.mutate(companySymbol)}
                  starting={mutation.isPending}
                />
              ) : (
                <p className="py-6 text-sm text-on-surface-variant">This address does not hold a US ticker.</p>
              ))}
            {!companySymbol && !starting && (
              // Below its least height, room for two readable lists, the page scrolls instead.
              <div className="flex-1 min-h-[30.75rem] flex flex-col gap-3">
                <SymbolBoard ownerId={ownerId} size={sizeOf('symbols')} {...symbolList} />
                <CompanyList ownerId={ownerId} size={sizeOf('companies')} onOpened={focusPage} />
              </div>
            )}
          </>
        )}
        {runId && (
          <ReportLoadBoundary resetKey={runId}>
            <Suspense fallback={loadingLine}>
              <FlaggedReport
                report={
                  // Hidden while a new run starts, so one status speaks at a time.
                  selectedRun && !showRouteRunError && !starting
                    ? {
                        run: selectedRun,
                        history: allRuns,
                        historical: isHistorical,
                        exhausted: isPollingExhausted(selectedRun, routeUpdateCount),
                        onCheckAgain: () => void refetchRouteRun(),
                        mode: reportMode,
                        onModeChange: (m: ReportMode) => writeSession(SESSION_REPORT_MODE, ownerId, m),
                        onRunAgain: () => pickSymbol(selectedRun.symbol),
                      }
                    : null
                }
              >
                {newRunState}
                {isRouteRunLoading && loadingLine}
                {showRouteRunError && (
                  <div role="alert" className="border border-error-container bg-error-container/30 p-4 text-error">
                    <p className="font-medium font-label">Failed to load research run.</p>
                    <p className="mt-1 text-sm font-body">
                      {routeRunError instanceof Error
                        ? routeRunError.message
                        : 'An error occurred while fetching the run.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => void refetchRouteRun()}
                      className="mt-3 px-4 py-2 bg-surface-container hover:bg-surface-container-highest text-on-surface text-xs font-bold font-label uppercase tracking-widest border border-outline-variant transition-colors"
                    >
                      Try again
                    </button>
                  </div>
                )}
              </FlaggedReport>
            </Suspense>
          </ReportLoadBoundary>
        )}
        <Drawer open={historyPanel.open} onClose={historyPanel.close} title="Research History" note="Every run, newest first">
          <ResearchHistory onClose={historyPanel.close} />
        </Drawer>
      </div>
    );
  }

  return (
    <div className="w-full max-w-5xl mx-auto px-6 flex flex-col gap-12">
      {/* Search Header and Input */}
      <section className="flex flex-col gap-6">
        <div className="flex items-center justify-between">
          <div className="flex flex-col gap-2">
            <h1 className="text-4xl font-extrabold tracking-tighter text-primary">Vantage.</h1>
            <p className="text-on-surface-variant font-label tracking-wide uppercase text-sm">
              End-of-day equity research
            </p>
          </div>

          <div className="flex items-center gap-2">
            {runId && (
              <button
                type="button"
                onClick={startNewResearch}
                className="lg:hidden px-4 py-2 text-xs font-label uppercase tracking-widest border border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-on-surface hover:border-outline transition-colors"
              >
                New research
              </button>
            )}
            <button
              type="button"
              onClick={historyPanel.show}
              className="px-4 py-2 text-xs font-label uppercase tracking-widest border border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-on-surface hover:border-outline transition-colors flex items-center gap-2"
            >
              <span>View History</span>
            </button>
          </div>
        </div>

        <SymbolSearchForm
          value={symbolInput}
          onChange={setSymbolInput}
          onSubmit={handleSubmit}
          recent={recentSymbols(allRuns)}
          onPickRecent={setSymbolInput}
          submitting={mutation.isPending}
          valid={isValidSymbol}
          inputRef={searchRef}
        />
      </section>

      {/* Main Workspace Area */}
      <div className="flex flex-col gap-6">
        {mutation.isPending && (
          <div role="status" className="flex flex-col gap-2 py-4">
            <div className="flex items-center gap-4">
              <div className="w-2 h-2 bg-primary animate-pulse" />
              <p className="text-outline text-xs font-label uppercase tracking-[0.2em] animate-pulse">
                Running research analysis for {mutation.variables}...
              </p>
            </div>
            <span className="text-xs font-label text-outline pl-6">
              Verifying 21 trading sessions and fetching EOD snapshot
            </span>
          </div>
        )}

        {mutation.isError && (
          <ResearchError
            error={mutation.error}
            onRetry={handleRetry}
            onReauth={handleSignOutAndAuth}
            retrying={mutation.isPending}
          />
        )}

        {!mutation.isPending && !mutation.isError && isRouteRunLoading && (
          <div role="status" className="flex items-center gap-4 py-4">
            <div className="w-2 h-2 bg-primary animate-pulse" />
            <p className="text-outline text-xs font-label uppercase tracking-[0.2em] animate-pulse">
              Loading research run...
            </p>
          </div>
        )}

        {!mutation.isPending && !mutation.isError && showRouteRunError && (
          <div className="border border-error-container bg-error-container/30 p-6 text-error">
            <p className="font-medium font-label">Failed to load research run.</p>
            <p className="mt-1 text-sm font-body">
              {routeRunError instanceof Error
                ? routeRunError.message
                : 'An error occurred while fetching the run.'}
            </p>
            <button
              type="button"
              onClick={() => void refetchRouteRun()}
              className="mt-4 px-4 py-2 bg-surface-container hover:bg-surface-container-highest text-on-surface text-xs font-bold font-label uppercase tracking-widest border border-outline-variant transition-colors"
            >
              Try again
            </button>
          </div>
        )}

        {!mutation.isPending &&
          !mutation.isError &&
          !isRouteRunLoading &&
          !showRouteRunError &&
          selectedRun &&
          (selectedRun.workflow_status === 'running' ? (
            <RunningPanel
              run={selectedRun}
              exhausted={isPollingExhausted(selectedRun, routeUpdateCount)}
              onCheckAgain={() => void refetchRouteRun()}
            />
          ) : (
            <ResearchResult run={selectedRun} historical={isHistorical} />
          ))}

        {!mutation.isPending &&
          !mutation.isError &&
          !isRouteRunLoading &&
          !showRouteRunError &&
          !selectedRun && (
          <div className="border border-outline-variant/30 bg-surface-container-low p-12 text-center text-outline font-label">
            <p className="text-sm">Enter a US equity symbol above to begin an EOD research run.</p>
          </div>
        )}
      </div>

      <ResearchStatusStrip run={selectedRun} />

      {/* Slide-over History Drawer */}
      <Drawer open={historyPanel.open} onClose={historyPanel.close} title="Research History" note="Every run, newest first">
        <ResearchHistory onClose={historyPanel.close} />
      </Drawer>
    </div>
  );
}
