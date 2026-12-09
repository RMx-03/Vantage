import type { Reason, ReasonSeverity, ResearchMetric, ResearchRun } from '../../../types/research';
import { metricGroupOf, type MetricGroup } from '../metricGroups';

/** What the metrics table and the metrics sheet share: rows, windows, Δ prev and severity. */

export const SEVERITY_ICON: Record<ReasonSeverity, [icon: string, colour: string]> = {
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

export function delta(m: ResearchMetric, prev: number | null | undefined): string {
  if (prev == null || m.value == null) return '';
  const d = m.value - prev;
  const abs = Math.abs(d);
  if (m.unit === 'ratio') return `${sign(d)}${(abs * 100).toFixed(2)}pt`;
  if (m.unit === 'usd') return `${sign(d)}${compactUsd.format(abs)}`;
  return `${sign(d)}${abs.toFixed(m.unit === 'count' || m.unit === 'sessions' ? 0 : 2)}`;
}

export function windowOf(m: ResearchMetric, group: MetricGroup): string {
  if (m.window_sessions) return `${m.window_sessions}s`;
  const date = new Date(m.as_of);
  if (group === 'macro' && !Number.isNaN(date.getTime())) return shortDate.format(date);
  if (group === 'fundamentals' && !Number.isNaN(date.getTime())) return `FY${date.getUTCFullYear()}`;
  return WINDOW[m.key] ?? '—';
}

/** A fiscal-year figure whose period ended more than 18 months before the run's market date. */
export function isOldPeriod(m: ResearchMetric, runAsOf: string | null): boolean {
  if (!runAsOf) return false;
  const limit = new Date(runAsOf);
  limit.setUTCMonth(limit.getUTCMonth() - 18);
  return Date.parse(m.as_of) < limit.getTime();
}

export const severityOf = (rs: Reason[]): ReasonSeverity =>
  rs.some((r) => r.severity === 'blocking') ? 'blocking' : rs.some((r) => r.severity === 'warning') ? 'warning' : 'info';

export interface MetricCell {
  key: string;
  /** Null: a reason names a metric the run never computed (no cross-check provider). */
  m: ResearchMetric | null;
  group: MetricGroup;
  reasons: Reason[];
  severity: ReasonSeverity | null;
  /** The row or cell title: the full label leads, since a narrow cell truncates it. */
  title: string;
  /** A fundamentals figure from a period ended more than 18 months before the run. */
  old: boolean;
  win: string;
  delta: string;
}

/** Every metric of the run, plus any a reason names that the run lacks, so none is hidden. */
export function metricCells(run: ResearchRun, previous: ResearchRun | null): MetricCell[] {
  const byKey = new Map<string, Reason[]>();
  for (const r of run.reasons) for (const k of r.metric_keys) byKey.set(k, [...(byKey.get(k) ?? []), r]);
  const prev = new Map((previous?.metrics ?? []).map((m) => [m.key, m.value]));
  const rows: { key: string; m: ResearchMetric | null }[] = run.metrics.map((m) => ({ key: m.key, m }));
  for (const k of byKey.keys()) if (!run.metrics.some((m) => m.key === k)) rows.push({ key: k, m: null });

  return rows.map(({ key, m }) => {
    const group = metricGroupOf(key);
    const reasons = byKey.get(key) ?? [];
    const win = m ? windowOf(m, group) : '—';
    const d = m ? delta(m, prev.get(key)) : '';
    const codes = reasons.map((r) => r.code).join(', ');
    return {
      key,
      m,
      group,
      reasons,
      severity: reasons.length ? severityOf(reasons) : null,
      title: `${m ? `${m.label} · ` : ''}${key} · window ${win}${previous && d ? ` · Δ prev ${d}` : ''}${codes ? ` · ${codes}` : ''}`,
      old: m !== null && group === 'fundamentals' && isOldPeriod(m, run.as_of),
      win,
      delta: d,
    };
  });
}
