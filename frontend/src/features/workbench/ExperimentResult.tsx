import { useEffect, useRef, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  deleteExperiment,
  experimentPollInterval,
  exportExperiment,
  getExperiment,
  replayExperiment,
} from '../../api/experiments';
import { ApiError } from '../../api/researchRuns';
import { FigureTable, LineChart, MicroLabel, SignedValue, StatusChip } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import type { Experiment, ExportFormat, SimulationMetrics, WalkForwardResult } from '../../types/experiments';
import { formatUtcDate } from '../research/dateFormatters';
import ReportPanel from '../research/report/ReportPanel';
import ReportTabs from '../research/report/ReportTabs';
import { useFitsViewport } from '../research/report/useFitsViewport';
import FindingsPanel from './FindingsPanel';
import MetricsTable from './MetricsTable';
import TradesTable from './TradesTable';
import WorkbenchShell from './WorkbenchShell';
import { describeStrategy, num, pct, signedPct } from './format';

const ACTION =
  'inline-flex items-center gap-1.5 h-7 px-2.5 max-sm:gap-1 max-sm:px-1.5 border border-outline-variant font-label text-[11px] uppercase tracking-widest text-on-surface-variant hover:border-outline hover:text-on-surface transition-colors disabled:opacity-50';

const message = (error: unknown) =>
  error instanceof ApiError ? error.error.message : 'The request failed.';

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  // Revoking in the same task can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export default function ExperimentResult() {
  const { experimentId = '' } = useParams<{ experimentId: string }>();
  const ownerId = useAuth().user?.id ?? null;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const key = ['experiment', ownerId, experimentId];

  const query = useQuery({
    queryKey: key,
    queryFn: () => getExperiment(experimentId),
    enabled: Boolean(experimentId),
    refetchInterval: (q) => experimentPollInterval(q.state.data, q.state.dataUpdateCount),
  });
  const done = () => void queryClient.invalidateQueries({ queryKey: ['experiments', ownerId] });
  const replay = useMutation({
    mutationFn: (id: string) => replayExperiment(id),
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteExperiment(id),
    onSuccess: done,
  });
  const exporter = useMutation({
    mutationFn: (format: ExportFormat) => exportExperiment(experimentId, format),
    onSuccess: ({ blob, filename }) => download(blob, filename),
  });

  // Navigate from these, not from the hooks' onSuccess: they are skipped once the user has left the
  // page, and `shownId` covers a move to another experiment, which keeps this component.
  const shownId = useRef(experimentId);
  useEffect(() => {
    shownId.current = experimentId;
  }, [experimentId]);
  const onReplay = (id: string) =>
    replay.mutate(id, {
      onSuccess: (next) => {
        if (shownId.current === id) navigate(`/app/workbench/${next.id}`);
      },
    });
  const onDelete = (id: string) =>
    remove.mutate(id, {
      onSuccess: () => {
        // Replaced, so Back never opens the deleted experiment.
        if (shownId.current === id) navigate('/app/workbench', { replace: true });
      },
    });

  const fits = useFitsViewport();
  const experiment = query.data;
  if (query.isLoading) return <Shell><MicroLabel>Loading experiment…</MicroLabel></Shell>;
  if (!experiment)
    return (
      <Shell>
        <div role="alert" className="text-error font-body text-sm">
          {query.isError ? message(query.error) : 'Experiment not found.'}
        </div>
      </Shell>
    );

  const count = queryClient.getQueryState(key)?.dataUpdateCount ?? 0;
  const exhausted =
    experiment.status === 'running' && experimentPollInterval(experiment, count) === false;
  const actionError = replay.error ?? remove.error ?? exporter.error;
  const { spec, result } = experiment;

  return (
    <Shell fit={fits && Boolean(result)}>
      <section className="@container shrink-0 bg-surface-container-low border border-outline-variant">
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2 px-3 pt-2.5">
          {/* The status follows the last word of the question, however many lines that takes. */}
          <div className="flex-1 basis-80 min-w-0 text-lg/7">
            <h1 className="inline mr-3 font-extrabold tracking-tight text-primary [overflow-wrap:anywhere]">{spec.question}</h1>
            <span className="inline-block align-middle leading-none">
              <StatusChip
                status={experiment.research_status ?? (experiment.status === 'failed' ? 'failed' : 'unknown')}
                label={experiment.research_status ? undefined : experiment.status}
              />
            </span>
          </div>
          {experiment.status !== 'running' && (
            <div className="flex flex-wrap gap-1.5 sm:gap-2">
              {experiment.status === 'succeeded' && (
                <Action icon="replay" label="Replay from saved inputs" disabled={replay.isPending} onClick={() => onReplay(experiment.id)}>
                  Replay
                </Action>
              )}
              <Action icon="download" label="Export CSV" onClick={() => exporter.mutate('csv')}>CSV</Action>
              <Action icon="download" label="Export JSON" onClick={() => exporter.mutate('json')}>JSON</Action>
              <Action
                icon="delete"
                label="Delete"
                disabled={remove.isPending}
                onClick={() => {
                  if (window.confirm('Delete this experiment? This cannot be undone.')) onDelete(experiment.id);
                }}
              />
            </div>
          )}
        </div>
        <div className="flex flex-col gap-1 px-3 pt-1 pb-2.5 font-label text-xs text-on-surface-variant">
          <p>
            {describeStrategy(spec.strategy)} · {spec.symbols.join(', ')} · {formatUtcDate(spec.start)} →{' '}
            {spec.end ? formatUtcDate(spec.end) : 'latest'} · {spec.cost_bps ?? 10} bps per side ·{' '}
            <span className="text-on-surface">{experiment.label}</span>
            {experiment.replay_of && (
              <>
                {' · '}
                <Link to={`/app/workbench/${experiment.replay_of}`} className="underline hover:text-on-surface">
                  replay of an earlier experiment
                </Link>
              </>
            )}
          </p>
          {spec.hypothesis && <p className="[overflow-wrap:anywhere]">Hypothesis: {spec.hypothesis}</p>}
        </div>
        {actionError && (
          <p role="alert" className="px-3 pb-2.5 text-sm text-error font-body">
            {message(actionError)}
          </p>
        )}
        {result && <KeyFigures metrics={result.metrics} benchmark={result.benchmark_metrics} name={spec.benchmark ?? 'SPY'} />}
        {experiment.status === 'running' && (
          <div className="flex items-center gap-4 min-h-11 px-3 py-2 border-t border-outline-variant/40">
            <p role="status" className="text-xs font-label uppercase tracking-widest text-on-surface-variant">
              Simulation running…
            </p>
            {exhausted && (
              <button type="button" className={ACTION} onClick={() => void query.refetch()}>
                Check again
              </button>
            )}
          </div>
        )}
        {experiment.status === 'failed' && (
          <div className="m-3 mt-0 border border-error-container bg-error-container/30 p-3 text-error">
            <p className="text-sm font-body">{experiment.error_message}</p>
            <p className="mt-1 text-[10px] font-label uppercase tracking-widest">{experiment.error_code}</p>
          </div>
        )}
      </section>

      {result && <ResultBody experiment={experiment} result={result} fit={fits} />}
    </Shell>
  );
}

function Shell({ fit, children }: { fit?: boolean; children: ReactNode }) {
  return <WorkbenchShell current="Experiment result" fit={fit}>{children}</WorkbenchShell>;
}

/** A small button whose full meaning is its label; the visible words, if any, are part of it. */
function Action({
  icon,
  label,
  children,
  ...rest
}: {
  icon: string;
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <button type="button" aria-label={label} title={label} className={ACTION} {...rest}>
      <span aria-hidden="true" className="material-symbols-outlined text-[16px] leading-none">
        {icon}
      </span>
      {children}
    </button>
  );
}

/** The headline numbers, each over the benchmark's. The Metrics tab has them all, with the reasons. */
function KeyFigures({
  metrics: m,
  benchmark: b,
  name,
}: {
  metrics?: SimulationMetrics | null;
  benchmark?: SimulationMetrics | null;
  name: string;
}) {
  const figures: [string, ReactNode, string][] = [
    ['Total return', <SignedValue value={m?.total_return ?? null} formatted={pct(m?.total_return)} />, signedPct(b?.total_return)],
    ['CAGR', <SignedValue value={m?.cagr ?? null} formatted={pct(m?.cagr)} />, signedPct(b?.cagr)],
    ['Volatility', pct(m?.volatility), pct(b?.volatility)],
    ['Sharpe', num(m?.sharpe), num(b?.sharpe)],
    ['Max drawdown', <SignedValue value={m?.max_drawdown ?? null} formatted={pct(m?.max_drawdown)} />, pct(b?.max_drawdown)],
    ['Costs', pct(m?.costs), pct(b?.costs)],
    ['Exposure', pct(m?.exposure), pct(b?.exposure)],
  ];
  return (
    <dl className="grid grid-cols-2 @xl:grid-cols-4 @4xl:grid-cols-7 overflow-hidden">
      {figures.map(([label, value, other]) => (
        <div key={label} className="-ml-px px-3 py-1.5 border-t border-l border-outline-variant/40 min-w-0">
          <dt className="font-label text-[10px] uppercase tracking-widest text-outline">{label}</dt>
          <dd className="font-label tabular-nums">
            <span className="block text-base/5 font-bold text-on-surface">{value}</span>
            <span className="text-[10px] text-on-surface-variant">
              {name} {other}
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

const whole = (n: number) => num(n, 0);

function chartOf(title: string, benchmark: string, series: NonNullable<WalkForwardResult['oos_series']>, fill = false) {
  return (
    <LineChart
      title={title}
      dates={series.dates}
      format={whole}
      fill={fill}
      series={[
        { name: 'Net', values: series.nav },
        { name: 'Gross', values: series.gross_nav },
        ...(series.benchmark_nav ? [{ name: benchmark, values: series.benchmark_nav }] : []),
      ]}
    />
  );
}

function ResultBody({
  experiment,
  result,
  fit,
}: {
  experiment: Experiment;
  result: NonNullable<Experiment['result']>;
  fit: boolean;
}) {
  // In the url, so the open tab survives leaving the page, Back and reload.
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const benchmark = experiment.spec.benchmark ?? 'SPY';
  // Side by side the panels scroll; stacked, a wide table scrolls in its own box.
  const box = (content: ReactNode, className = '') =>
    fit ? content : <div className={`overflow-x-auto ${className}`}>{content}</div>;

  return (
    <div className={fit ? 'flex-1 min-h-0 grid grid-cols-[minmax(0,1fr)_minmax(29.5rem,40%)] grid-rows-[minmax(0,1fr)] gap-3' : 'flex flex-col gap-3'}>
      <div className="flex flex-col gap-3 min-w-0 min-h-0">
        {result.series && (
          <ReportPanel title="Simulated value" fit={fit} className={fit ? 'flex-1' : ''}>
            {chartOf('Simulated value, net and gross of costs', benchmark, result.series, fit)}
          </ReportPanel>
        )}
        <FindingsPanel findings={result.findings} fit={fit} className={fit ? 'shrink-0 max-h-2/5' : ''} />
      </div>
      <ReportTabs
        label="Experiment details"
        fit={fit}
        active={params.get('tab') ?? 'metrics'}
        onChange={(tab) => setParams({ tab }, { replace: true, state })}
        tabs={[
          {
            id: 'metrics',
            label: 'Metrics',
            content: box(
              <MetricsTable
                columns={[
                  { name: 'Simulation', metrics: result.metrics },
                  { name: benchmark, metrics: result.benchmark_metrics },
                ]}
              />,
            ),
          },
          {
            id: 'costs',
            label: 'Costs',
            content: box(
              <FigureTable
                caption="Cost stress"
                head={['Cost multiple', 'Bps per side', 'Total return', 'Sharpe']}
                rows={result.cost_stress.map((c) => [
                  `${c.multiplier}×`,
                  c.cost_bps,
                  signedPct(c.metrics.total_return),
                  num(c.metrics.sharpe),
                ])}
              />,
            ),
          },
          {
            id: 'walk-forward',
            label: 'Walk-forward',
            content: <WalkForward result={result.walk_forward} benchmark={benchmark} box={box} />,
          },
          {
            id: 'trades',
            label: 'Trades',
            content: box(<TradesTable trades={result.trades} total={result.trade_count ?? undefined} />, 'max-h-96'),
          },
          {
            id: 'versions',
            label: 'Versions',
            content: (
              <dl className="flex flex-col gap-2.5">
                {Object.entries(experiment.versions).map(([k, v]) => (
                  <div key={k}>
                    <dt><MicroLabel>{k.replace(/_/g, ' ')}</MicroLabel></dt>
                    <dd className="font-label text-xs text-on-surface break-all">{v}</dd>
                  </div>
                ))}
              </dl>
            ),
          },
        ]}
      />
    </div>
  );
}

const TRIAL_OUTCOME = { succeeded: 'Ran', failed: 'Failed', not_run: 'Not run' } as const;
const NOTE = 'text-sm text-on-surface-variant font-body';

/** A range of dates that breaks after the arrow and nowhere else. */
const Span = ({ from, to }: { from: string; to: string }) => (
  <>
    <span className="whitespace-nowrap">{formatUtcDate(from)} →</span>{' '}
    <span className="whitespace-nowrap">{formatUtcDate(to)}</span>
  </>
);

function WalkForward({
  result,
  benchmark,
  box,
}: {
  result: WalkForwardResult | null | undefined;
  benchmark: string;
  box: (content: ReactNode) => ReactNode;
}) {
  if (!result)
    return <p className={NOTE}>No candidates were given, so there is no walk-forward evaluation.</p>;
  if (result.status === 'insufficient_data')
    return (
      <p className={NOTE}>
        There was too little history for three walk-forward windows, so only the full-period
        simulation is shown.
      </p>
    );
  const chosen = (index: number | null) => {
    if (index === null) return 'none';
    const trial = result.trials.find((t) => t.index === index);
    return trial ? `#${index + 1} ${describeStrategy(trial.params)}` : `#${index + 1}`;
  };
  return (
    <div className="flex flex-col gap-5">
      <p className={NOTE}>
        {result.trial_count} candidate trials. Each test window uses the candidate with the best
        training Sharpe; the curve below joins the test windows only.
      </p>
      {result.oos_series && chartOf('Out-of-sample value', benchmark, result.oos_series)}
      {box(
        <FigureTable
          caption="Walk-forward windows"
          head={['Training', 'Test', 'Candidate', 'Training Sharpe']}
          text={3}
          rows={result.windows.map((w) => [
            <Span from={w.train_start} to={w.train_end} />,
            <Span from={w.test_start} to={w.test_end} />,
            chosen(w.selected),
            num(w.train_sharpe),
          ])}
        />,
      )}
      {result.trials.length > 0 &&
        box(
          <FigureTable
            caption="Candidate trials"
            head={['Candidate', 'Settings', 'Outcome']}
            text={3}
            rows={result.trials.map((t) => [
              `#${t.index + 1}`,
              describeStrategy(t.params),
              `${TRIAL_OUTCOME[t.status]}${t.error ? `: ${t.error}` : ''}`,
            ])}
          />,
        )}
      {result.oos_metrics &&
        box(
          <MetricsTable
            caption="Out-of-sample metrics"
            columns={[{ name: 'Out of sample', metrics: result.oos_metrics }]}
          />,
        )}
    </div>
  );
}
