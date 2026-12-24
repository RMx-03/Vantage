import { useId } from 'react';
import type { DataQuality, ProviderRole, ReportMode, ResearchRun } from '../../../types/research';
import { CopyButton, QualityDot, SignedValue, StatusChip } from '../../../components/ui';
import { qualityWord } from '../qualityStyles';
import { formatUtcDate } from '../dateFormatters';
import { isDirectionalMetric } from '../metricGroups';
import { formatMetricValue } from './formatMetric';

/** The headline numbers, in the mockup's order. */
const HEADLINE: [short: string, key: string][] = [
  ['1D', 'return_1_session'],
  ['5D', 'return_5_sessions'],
  ['20D', 'return_20_sessions'],
  ['vs SPY 20D', 'excess_return_20_vs_spy'],
  ['vs sector 20D', 'excess_return_20_vs_sector'],
  ['Vol 20D', 'annualized_volatility_20'],
  ['Max DD 20D', 'max_drawdown_20'],
  ['ADV 20D', 'average_dollar_volume_20'],
];

/** Data role → snapshot provider role (the model's provider comes from model_info). */
const ROLES: [name: string, key: keyof DataQuality, providerRole: ProviderRole | null][] = [
  ['Prices', 'prices', 'market'],
  ['News', 'news', 'news'],
  ['Filings', 'filings', 'filings'],
  ['Fund.', 'fundamentals', 'fundamentals'],
  ['Macro', 'macro', 'macro'],
  ['X-check', 'crosscheck', 'crosscheck'],
  ['Model', 'model', null],
];

const MODES: [mode: ReportMode, icon: string, name: string][] = [
  ['A', 'view_column', 'Workstation'],
  ['B', 'grid_view', 'Quadrants'],
  ['C', 'table_rows', 'Snapshot sheet'],
  ['D', 'view_agenda', 'Stacked'],
];

/** Switches the report mode for the session. Below 1280 × 700 every mode stacks, so they are disabled. */
function ModeButtons({
  mode,
  fits,
  onModeChange,
}: {
  mode: ReportMode;
  fits: boolean;
  onModeChange: (mode: ReportMode) => void;
}) {
  const reasonId = useId();
  return (
    <div className="flex items-center gap-1.5">
      <div
        role="group"
        aria-label="Report mode"
        aria-describedby={fits ? undefined : reasonId}
        className="flex border border-outline-variant/40"
      >
        {MODES.map(([m, icon, name]) => (
          <button
            key={m}
            type="button"
            aria-label={name}
            title={`${m} · ${name}`}
            aria-pressed={mode === m}
            disabled={!fits}
            onClick={() => onModeChange(m)}
            className={`p-1 disabled:opacity-60 ${mode === m ? 'bg-surface-container-highest text-on-surface' : 'text-outline hover:text-on-surface'}`}
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[15px] leading-none block">
              {icon}
            </span>
          </button>
        ))}
      </div>
      {!fits && (
        <span id={reasonId} className="font-label text-[10px] text-outline whitespace-nowrap">
          Stacked below 1280 × 700
        </span>
      )}
    </div>
  );
}

const muted = (text: string) => <span className="text-outline font-body font-normal text-[11px]">{text}</span>;

function HeadlineValue({ run, metricKey }: { run: ResearchRun; metricKey: string }) {
  const m = run.metrics.find((x) => x.key === metricKey);
  // An absent metric says nothing about why it is missing, so it reads as a missing value.
  if (!m) return muted('Unavailable');
  const formatted = formatMetricValue(m.value, m.unit);
  if (isDirectionalMetric(m.key)) return <SignedValue value={m.value} formatted={formatted} />;
  return formatted === null ? muted('Unavailable') : <span className="text-on-surface">{formatted}</span>;
}

function QualityGroup({ run, quality }: { run: ResearchRun; quality: DataQuality }) {
  const registry = run.snapshot?.providers;
  const providers = new Map((registry ?? []).map((p) => [p.role, p.provider]));
  const noProvider = registry?.length ? 'no provider' : 'provider not recorded';
  return (
    <div
      role="group"
      aria-label="Data quality"
      className="flex-1 basis-[22rem] flex flex-col justify-center gap-1 px-3 py-1.5 border-l border-outline-variant/30 min-w-0"
    >
      <div className="flex items-center gap-2 font-label text-[10px] uppercase tracking-widest text-outline">
        Data <QualityDot quality={quality.overall} label="Overall" />
        <span aria-hidden="true">{quality.overall.replace(/_/g, ' ')}</span>
      </div>
      <div className="flex flex-wrap gap-x-2.5 gap-y-0.5">
        {ROLES.map(([name, key, role]) => {
          const state = quality[key];
          // Runs saved before a role existed record nothing for it; claim nothing either.
          if (state == null) return null;
          const who = (role ? providers.get(role) : run.model_info?.model) ?? noProvider;
          return (
            <span key={key} className="inline-flex items-center gap-1 font-label text-[10px] text-on-surface-variant">
              <QualityDot quality={state} label={`${name} (${who})`} />
              <span aria-hidden="true">{name}</span>
              {qualityWord(state) && (
                <span aria-hidden="true" className="text-outline">
                  {qualityWord(state)}
                </span>
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** The report's header: identity, status, summary, the 8 headline numbers and per-role quality. */
export default function ReportHeaderStrip({
  run,
  historical = false,
  onOpenReceipt,
  mode = 'D',
  fits = false,
  onModeChange,
  onRunAgain,
}: {
  run: ResearchRun;
  historical?: boolean;
  onOpenReceipt: () => void;
  /** The mode on screen; the buttons show only when the caller can switch it. */
  mode?: ReportMode;
  fits?: boolean;
  onModeChange?: (mode: ReportMode) => void;
  /** Puts the symbol in the search box; the user still starts the run there. */
  onRunAgain?: () => void;
}) {
  const running = run.workflow_status === 'running';
  const failed = run.workflow_status === 'failed';
  const flagged = new Set(run.reasons.flatMap((r) => r.metric_keys));
  const showStats = !running && !failed;

  return (
    <section className="bg-surface-container-low border border-outline-variant shrink-0">
      {historical && (
        <div className="flex items-center justify-between border-b border-primary/30 bg-primary/5 px-3 py-1 font-label text-[10px] uppercase tracking-widest text-primary">
          <span className="font-semibold">Historical run result</span>
          <span>Original as of: {formatUtcDate(run.as_of ?? '')}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 border-b border-outline-variant/30">
        <h1 className="text-2xl font-label font-bold tracking-tight text-on-surface leading-none">
          {run.symbol}
        </h1>
        <span className="text-[10px] font-label text-outline uppercase tracking-widest">
          EOD Research Analysis
        </span>
        {running ? <StatusChip status={null} label="running" /> : <StatusChip status={run.research_status} />}
        <span className="text-xs text-on-surface-variant truncate min-w-0 flex-1" title={run.summary ?? undefined}>
          {run.summary ?? (showStats ? 'Summary unavailable for this run.' : '')}
        </span>
        <span className="text-[11px] text-outline font-label whitespace-nowrap">
          As of{' '}
          <b className="text-on-surface-variant">{run.as_of ? formatUtcDate(run.as_of) : 'Unavailable'}</b>
        </span>
        <CopyButton
          value={`${window.location.origin}/app/research/${run.run_id}`}
          label="Copy link to this run"
        />
        {onModeChange && <ModeButtons mode={mode} fits={fits} onModeChange={onModeChange} />}
        {onRunAgain && !running && (
          <button
            type="button"
            title={`Put ${run.symbol} in the search box`}
            onClick={onRunAgain}
            className="flex items-center gap-1 px-2 py-0.5 text-outline hover:text-on-surface border border-outline-variant/40 font-label text-[10px] uppercase tracking-widest"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[14px]">
              refresh
            </span>
            Run again
          </button>
        )}
        <button
          type="button"
          onClick={onOpenReceipt}
          className="flex items-center gap-1 px-2 py-0.5 text-outline hover:text-on-surface border border-outline-variant/40 font-label text-[10px] uppercase tracking-widest"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[14px]">
            receipt_long
          </span>
          Receipt
        </button>
      </div>

      {failed && (
        <div className="m-3 border border-error-container bg-error-container/30 p-3 text-error text-sm">
          <div className="font-semibold mb-1">Research run execution failed</div>
          <p>{run.error_message_safe || 'An unexpected error occurred during execution.'}</p>
          {run.error_code && <div className="mt-1 text-xs font-label">Code: {run.error_code}</div>}
          <div className="mt-1 text-xs font-label text-outline">Run ID: {run.run_id}</div>
        </div>
      )}

      {(showStats || run.data_quality) && (
        // The 8 cells need about 88 px each; where they lack it, the quality group moves below them.
        <div className="flex flex-wrap items-stretch">
          {showStats && (
            <dl className="grid grid-cols-4 md:grid-cols-8 flex-1 basis-[44rem] min-w-0">
              {HEADLINE.map(([short, key]) => {
                const isFlagged = flagged.has(key);
                const label = run.metrics.find((m) => m.key === key)?.label;
                // The sector ETF the API names ("... vs XLK") is shorter and more exact than "sector".
                const sector =
                  key === 'excess_return_20_vs_sector' ? label?.match(/ vs ([A-Z][A-Z.]{0,9})$/)?.[1] : undefined;
                return (
                  <div
                    key={key}
                    title={label ?? short}
                    className={`px-2 py-1.5 border-l border-outline-variant/30 min-w-0 ${isFlagged ? 'bg-sev-warn/5' : ''}`}
                  >
                    <dt className="font-label text-[9px] uppercase tracking-widest text-outline whitespace-nowrap flex items-center gap-1">
                      {sector ? `vs ${sector} 20D` : short}
                      {isFlagged && (
                        <>
                          <span aria-hidden="true" className="material-symbols-outlined text-[11px] text-sev-warn">
                            warning
                          </span>
                          <span className="sr-only">Flagged by a reason</span>
                        </>
                      )}
                    </dt>
                    <dd className="text-[15px] font-bold font-label tracking-tight tabular-nums whitespace-nowrap">
                      <HeadlineValue run={run} metricKey={key} />
                    </dd>
                  </div>
                );
              })}
            </dl>
          )}
          {run.data_quality && <QualityGroup run={run} quality={run.data_quality} />}
        </div>
      )}
    </section>
  );
}
