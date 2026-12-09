import type { Reason, ReasonSeverity, ResearchMetric, ResearchRun } from '../../../types/research';
import { QualityDot, SignedValue } from '../../../components/ui';
import { qualityWord } from '../qualityStyles';
import { formatUtcDate } from '../dateFormatters';
import { METRIC_GROUP_ORDER, isDirectionalMetric, metricGroupOf, type MetricGroup } from '../metricGroups';
import { formatMetricValue } from './formatMetric';

const FRED_NOTICE =
  'This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.';
const CBOE_NOTICE = 'VIX close: © Cboe, via FRED.';
const VOLATILITY_NOTICE = '* Volatility: 20-session annualized single-security variability; not portfolio risk.';

const RULE: Record<ReasonSeverity, string> = {
  info: 'border-l-2 border-sev-info',
  warning: 'border-l-2 border-sev-warn',
  blocking: 'border-l-2 border-sev-block',
};
const ICON: Record<ReasonSeverity, [icon: string, colour: string]> = {
  info: ['info', 'text-sev-info'],
  warning: ['warning', 'text-sev-warn'],
  blocking: ['block', 'text-sev-block'],
};
/** Windows the API does not state as sessions, as the mockup names them. */
const WINDOW: Record<string, string> = {
  filing_count_30d: '30d',
  insider_filing_count_90d: '90d',
  news_item_count: 'news',
  news_publisher_count: 'news',
  price_crosscheck_max_deviation: '21s',
};

const MINUS = '−';
const sign = (v: number) => (v > 0 ? '+' : v < 0 ? MINUS : '');
const compactUsd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 2,
});
const shortDate = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });

function delta(m: ResearchMetric, prev: number | null | undefined): string {
  if (prev == null || m.value == null) return '';
  const d = m.value - prev;
  const abs = Math.abs(d);
  if (m.unit === 'ratio') return `${sign(d)}${(abs * 100).toFixed(2)}pt`;
  if (m.unit === 'usd') return `${sign(d)}${compactUsd.format(abs)}`;
  return `${sign(d)}${abs.toFixed(m.unit === 'count' || m.unit === 'sessions' ? 0 : 2)}`;
}

function windowOf(m: ResearchMetric, group: MetricGroup): string {
  if (m.window_sessions) return `${m.window_sessions}s`;
  const date = new Date(m.as_of);
  if (group === 'macro' && !Number.isNaN(date.getTime())) return shortDate.format(date);
  if (group === 'fundamentals' && !Number.isNaN(date.getTime())) return `FY${date.getUTCFullYear()}`;
  return WINDOW[m.key] ?? '—';
}

/** A fiscal-year figure whose period ended more than 18 months before the run's market date. */
function isOldPeriod(m: ResearchMetric, runAsOf: string | null): boolean {
  if (!runAsOf) return false;
  const limit = new Date(runAsOf);
  limit.setUTCMonth(limit.getUTCMonth() - 18);
  return Date.parse(m.as_of) < limit.getTime();
}

const severityOf = (rs: Reason[]): ReasonSeverity =>
  rs.some((r) => r.severity === 'blocking') ? 'blocking' : rs.some((r) => r.severity === 'warning') ? 'warning' : 'info';

const muted = (text: string) => <span className="text-outline font-body font-normal text-[11px]">{text}</span>;

function Value({ m }: { m: ResearchMetric | null }) {
  // A metric the run never computed is absent, which is not the same as a missing value.
  if (!m) return muted('Not configured');
  const formatted = formatMetricValue(m.value, m.unit);
  if (isDirectionalMetric(m.key)) return <SignedValue value={m.value} formatted={formatted} />;
  return formatted === null ? muted('Unavailable') : <span className="text-on-surface">{formatted}</span>;
}

/** Every metric of the run as a dense, grouped table; reasons mark the rows they evaluated. */
export default function MetricsTable({
  run,
  previous,
  selectedReason,
  onSelectReason,
  narrow = false,
  groups,
}: {
  run: ResearchRun;
  /** The earlier run to compare against (see previousRun); null shows no Δ column. */
  previous: ResearchRun | null;
  selectedReason: string | null;
  onSelectReason?: (code: string) => void;
  /** Win and Δ prev move into the row title. */
  narrow?: boolean;
  groups?: MetricGroup[];
}) {
  const byKey = new Map<string, Reason[]>();
  for (const r of run.reasons) for (const k of r.metric_keys) byKey.set(k, [...(byKey.get(k) ?? []), r]);
  const highlighted = new Set(run.reasons.find((r) => r.code === selectedReason)?.metric_keys ?? []);
  const prev = new Map((previous?.metrics ?? []).map((m) => [m.key, m.value]));
  const showDelta = previous !== null && !narrow;

  // Reasons may point at a metric the run lacks (no cross-check provider): keep it visible.
  const rows: { key: string; m: ResearchMetric | null }[] = run.metrics.map((m) => ({ key: m.key, m }));
  for (const k of byKey.keys()) if (!run.metrics.some((m) => m.key === k)) rows.push({ key: k, m: null });

  const sections = METRIC_GROUP_ORDER.filter(({ group }) => !groups || groups.includes(group))
    .map(({ group, heading }) => ({ group, heading, items: rows.filter((r) => metricGroupOf(r.key) === group) }))
    .filter((s) => s.items.length > 0);

  if (sections.length === 0) {
    return <p className="text-sm text-outline">No quantitative metrics computed for this run.</p>;
  }

  const shown = sections.flatMap((s) => s.items);
  const macroValued = shown.some((r) => r.m && r.m.value !== null && metricGroupOf(r.key) === 'macro');
  const hasVolatility = shown.some((r) => r.key.includes('volatility'));
  const columns = 3 + (narrow ? 0 : 1) + (showDelta ? 1 : 0);

  return (
    <div>
      <table className="w-full border-collapse">
        <thead className="sticky top-0 z-10 bg-surface-container-low">
          <tr className="font-label text-[9px] uppercase tracking-widest text-outline">
            <th className="text-left px-2 h-6 font-medium">Metric</th>
            <th className="text-right px-2 font-medium">Value</th>
            {!narrow && <th className="text-right px-2 font-medium">Win</th>}
            <th className="px-1.5 font-medium" title="Quality">
              Q
            </th>
            {showDelta && <th className="text-right px-2 font-medium">Δ prev</th>}
          </tr>
        </thead>
        <tbody>
          {sections.map(({ group, heading, items }) => [
            <tr key={group}>
              <th
                colSpan={columns}
                scope="colgroup"
                className="h-5 px-2 text-left bg-surface-container font-label text-[9px] font-normal uppercase tracking-widest text-on-surface-variant"
              >
                {heading}
              </th>
            </tr>,
            ...items.map(({ key, m }) => {
              const reasons = byKey.get(key) ?? [];
              const severity = reasons.length ? severityOf(reasons) : null;
              const selected = highlighted.has(key);
              const win = m ? windowOf(m, group) : '—';
              const d = m ? delta(m, prev.get(key)) : '';
              const codes = reasons.map((r) => r.code).join(', ');
              const old = m !== null && group === 'fundamentals' && isOldPeriod(m, run.as_of);
              const label = (
                <>
                  <span className={selected ? 'font-semibold' : ''}>{m?.label ?? key}</span>
                  {severity && (
                    <>
                      {' '}
                      <span aria-hidden="true" className={`material-symbols-outlined text-[11px] ${ICON[severity][1]}`}>
                        {ICON[severity][0]}
                      </span>
                      <span className="sr-only">Flagged by {codes}</span>
                    </>
                  )}
                </>
              );
              return (
                <tr
                  key={key}
                  // The full label leads: a narrow column truncates it, and look-alikes differ only at the end.
                  title={`${m ? `${m.label} · ` : ''}${key} · window ${win}${previous && d ? ` · Δ prev ${d}` : ''}${codes ? ` · ${codes}` : ''}`}
                  className={`border-b border-outline-variant/15 ${selected ? 'bg-surface-container-highest' : ''}`}
                >
                  <td
                    className={`h-[22px] px-2 w-full max-w-0 truncate text-[12px] text-on-surface ${severity ? RULE[severity] : ''}`}
                  >
                    {severity && onSelectReason ? (
                      <button
                        type="button"
                        aria-pressed={selected}
                        onClick={() => onSelectReason(selected && selectedReason ? selectedReason : reasons[0].code)}
                        className="w-full text-left truncate hover:underline"
                      >
                        {label}
                      </button>
                    ) : (
                      label
                    )}
                  </td>
                  <td className="px-1.5 text-right font-label font-bold text-[12px] tabular-nums whitespace-nowrap">
                    {old && m && (
                      <span
                        title={`Fiscal period ended ${formatUtcDate(m.as_of)}, more than 18 months before this run`}
                        className="mr-1.5 inline-flex items-center gap-0.5 border border-sev-warn/40 px-1 font-normal text-[9px] uppercase tracking-widest text-sev-warn"
                      >
                        <span aria-hidden="true" className="material-symbols-outlined text-[11px]">
                          history
                        </span>
                        Old FY
                      </span>
                    )}
                    <Value m={m} />
                  </td>
                  {!narrow && (
                    <td className="px-1.5 text-right font-label text-[10px] text-outline whitespace-nowrap">{win}</td>
                  )}
                  <td className="px-1.5">
                    <span className="inline-flex items-center gap-1">
                      <QualityDot quality={m?.quality ?? 'not_configured'} label="Quality" />
                      {qualityWord(m?.quality ?? 'not_configured') && (
                        <span aria-hidden="true" className="font-label text-[10px] text-outline">
                          {qualityWord(m?.quality ?? 'not_configured')}
                        </span>
                      )}
                    </span>
                  </td>
                  {showDelta && (
                    <td className="px-1.5 text-right font-label text-[10px] text-on-surface-variant tabular-nums whitespace-nowrap">
                      {d}
                    </td>
                  )}
                </tr>
              );
            }),
          ])}
        </tbody>
      </table>
      {(macroValued || hasVolatility) && (
        <div className="mt-2 space-y-0.5 px-2 text-[10px] text-outline font-body">
          {macroValued && (
            <>
              <p>{FRED_NOTICE}</p>
              <p>{CBOE_NOTICE}</p>
            </>
          )}
          {hasVolatility && <p className="italic">{VOLATILITY_NOTICE}</p>}
        </div>
      )}
    </div>
  );
}
