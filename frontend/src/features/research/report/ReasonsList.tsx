import type { Reason, ResearchRun } from '../../../types/research';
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

/** A single ratio metric against its policy threshold: bar, threshold tick, and the numbers in words. */
function Gauge({ value, threshold, formatted }: { value: number; threshold: number; formatted: string }) {
  const max = Math.max(value, threshold) * 1.3;
  return (
    <div className="flex items-center gap-2 mt-1.5">
      <div data-gauge aria-hidden="true" className="relative h-1.5 flex-1 bg-surface-container-highest">
        <div
          className={`absolute inset-y-0 left-0 ${value > threshold ? 'bg-sev-warn' : 'bg-on-surface-variant'}`}
          style={{ width: pct(value / max) }}
        />
        <div className="absolute -top-1 -bottom-1 w-0.5 bg-on-surface" style={{ left: pct(threshold / max) }} />
      </div>
      <span className="font-label text-[10px] text-outline tabular-nums whitespace-nowrap">
        {formatted} vs {(threshold * 100).toFixed(1)}%
      </span>
    </div>
  );
}

/** The policy reasons behind the result; selecting one highlights its metrics elsewhere. */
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

  return (
    <div>
      {notices.map((w, i) => (
        <div key={i} className="mb-2 border border-outline bg-surface-container-highest px-2 py-1.5 text-xs text-on-surface">
          <span className="font-label uppercase tracking-widest text-[9px]">Notice:</span> {w}
        </div>
      ))}
      {run.reasons.length === 0 ? (
        <p className="text-sm text-outline">No explicit policy reasons recorded for this run.</p>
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
    </div>
  );
}
