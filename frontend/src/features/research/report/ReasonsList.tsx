import type { PolicyCheck, Reason, ResearchRun } from '../../../types/research';
import { SeverityBadge } from '../../../components/ui';
import { formatMetricValue } from './formatMetric';

// border-l-sev-*, not border-sev-*: the generated CSS orders border-sev-* after border-outline*,
// so it would colour all four sides and hide the card's outline and selected state.
const RULE: Record<Reason['severity'], string> = {
  info: 'border-l-2 border-l-sev-info',
  warning: 'border-l-2 border-l-sev-warn',
  blocking: 'border-l-2 border-l-sev-block',
};

const pct = (x: number) => `${Math.min(100, Math.max(0, x * 100))}%`;

/** A value as a bar, with a tick at its policy threshold. */
function Bar({ value, threshold, className }: { value: number; threshold: number; className: string }) {
  const max = Math.max(value, threshold) * 1.3;
  return (
    <div data-gauge aria-hidden="true" className={`relative h-1.5 bg-surface-container-highest ${className}`}>
      <div
        className={`absolute inset-y-0 left-0 ${value >= threshold ? 'bg-sev-warn' : 'bg-on-surface-variant'}`}
        style={{ width: pct(value / max) }}
      />
      <div className="absolute -top-1 -bottom-1 w-0.5 bg-on-surface" style={{ left: pct(threshold / max) }} />
    </div>
  );
}

/** A single ratio metric against its policy threshold: the bar, and the numbers in words. */
function Gauge({ value, threshold, formatted }: { value: number; threshold: number; formatted: string }) {
  return (
    <div className="flex items-center gap-2 mt-1.5">
      <Bar value={value} threshold={threshold} className="flex-1" />
      <span className="font-label text-[10px] text-outline tabular-nums whitespace-nowrap">
        {formatted} vs {(threshold * 100).toFixed(1)}%
      </span>
    </div>
  );
}

const MARK: Record<PolicyCheck['state'], string> = {
  clear: 'bg-q-fresh',
  flagged: 'bg-sev-warn',
  not_checked: 'border border-dashed border-outline',
};

/** One check no reason card speaks for: what was found, and when it is flagged. */
function CheckRow({ check }: { check: PolicyCheck }) {
  return (
    // One line where the box is wide enough; what was found drops below where it is not.
    <li className="flex flex-wrap items-baseline gap-x-2 py-1 border-t border-outline-variant/15 first:border-t-0 leading-4">
      <span aria-hidden="true" className={`size-2 shrink-0 ${MARK[check.state]}`} />
      <span className="text-[13px] font-medium text-on-surface">{check.label}</span>
      <span className="text-[11px] text-outline">{check.rule}</span>
      <span className="ml-auto flex items-center gap-2 font-label text-xs text-on-surface tabular-nums">
        {check.value !== null && check.threshold !== null && (
          <Bar value={check.value} threshold={check.threshold} className="w-20 shrink-0" />
        )}
        <span className={check.state === 'flagged' ? 'text-[10px] uppercase text-sev-warn' : 'sr-only'}>
          {check.state.replace('_', ' ')}
        </span>
        <span>{check.finding}</span>
      </span>
    </li>
  );
}

/** Why the run has its status: the reasons flagged first, then the other checks it made. Selecting a reason highlights its metrics elsewhere. */
export default function ReasonsList({
  run,
  selectedReason,
  onSelectReason,
  onSetFilter,
}: {
  run: ResearchRun;
  selectedReason: string | null;
  onSelectReason: (code: string) => void;
  onSetFilter: (filter: string) => void;
}) {
  // The API copies each warning reason's description into warnings; the reason card shows it.
  const described = new Set(run.reasons.map((r) => r.description));
  const notices = run.warnings.filter((w) => !described.has(w));
  const checks = run.checks ?? [];
  const flagged = checks.filter((c) => c.state === 'flagged');
  // A flagged check's reason card already says it all.
  const rows = checks.filter((c) => c.state !== 'flagged' || c.reason_codes.length === 0);

  return (
    <div>
      {checks.length > 0 && (
        <p className="mb-1 font-label text-[11px] leading-4 text-on-surface-variant">
          {flagged.length} of {checks.length} checks flagged
        </p>
      )}
      {notices.map((w, i) => (
        <div key={i} className="mb-2 border border-outline bg-surface-container-highest px-2 py-1.5 text-xs text-on-surface">
          <span className="font-label uppercase tracking-widest text-[9px]">Notice:</span> {w}
        </div>
      ))}
      {run.reasons.length === 0 ? (
        checks.length === 0 && <p className="text-sm text-outline">Nothing was flagged in this run.</p>
      ) : (
        <ul className="space-y-2">
          {run.reasons.map((r) => {
            const selected = selectedReason === r.code;
            const m = r.metric_keys.length === 1 ? run.metrics.find((x) => x.key === r.metric_keys[0]) : undefined;
            const formatted = m ? formatMetricValue(m.value, m.unit) : null;
            const gauge =
              m?.unit === 'ratio' && m.value !== null && r.threshold != null && formatted !== null
                ? { value: m.value, threshold: r.threshold, formatted }
                : null;
            return (
              <li
                key={r.code}
                className={`border px-2.5 py-2 ${RULE[r.severity]} ${selected ? 'border-outline bg-surface-container-highest' : 'border-outline-variant/40 bg-surface-container'}`}
              >
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelectReason(r.code)}
                  className="w-full flex items-center gap-2 text-left"
                >
                  <SeverityBadge severity={r.severity} />
                  <span title={r.label} className="text-[13px] font-medium text-on-surface min-w-0 truncate">
                    {r.label}
                  </span>
                  <span title={r.code} className="ml-auto min-w-0 shrink-[4] truncate font-label text-[9px] text-outline">
                    {r.code}
                  </span>
                </button>
                <p className="mt-1 text-xs text-on-surface-variant">{r.description}</p>
                {gauge ? (
                  <Gauge {...gauge} />
                ) : (
                  r.threshold != null && (
                    <div className="mt-1 font-label text-[10px] text-outline">Threshold: {r.threshold}</div>
                  )
                )}
                {r.evidence_ids.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSetFilter(`reason:${r.code}`)}
                    className="mt-1 font-label text-[10px] text-primary hover:underline"
                  >
                    {r.evidence_ids.length} linked {r.evidence_ids.length === 1 ? 'source' : 'sources'}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > 0 && (
        <ul aria-label="Checks" className={run.reasons.length > 0 ? 'mt-2' : ''}>
          {rows.map((check) => (
            <CheckRow key={check.key} check={check} />
          ))}
        </ul>
      )}
    </div>
  );
}
