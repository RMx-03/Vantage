import { useEffect, useRef } from 'react';
import type { ReasonSeverity, ResearchRun } from '../../../types/research';
import { METRIC_GROUP_ORDER } from '../metricGroups';
import { metricCells } from './metricCells';
import { MetricLabel, MetricNotices, OldFyChip, QualityCell, Value } from './MetricsTable';

// border-l-sev-*, not border-sev-*: only the left edge takes the severity colour (as ReasonsList).
const RULE: Record<ReasonSeverity, string> = {
  info: 'border-l-2 border-l-sev-info',
  warning: 'border-l-2 border-l-sev-warn',
  blocking: 'border-l-2 border-l-sev-block',
};
const COLUMNS = 6;

/**
 * Mode C's metrics: every metric once, in a dense key/value grid of six columns, filled column by
 * column in group order. Window and Δ prev live in each cell's title.
 */
export default function MetricsSheet({
  run,
  previous,
  selectedReason,
  onSelectReason,
}: {
  run: ResearchRun;
  previous: ResearchRun | null;
  selectedReason: string | null;
  onSelectReason?: (code: string) => void;
}) {
  const cells = metricCells(run, previous);
  const firstSelected = useRef<HTMLDivElement>(null);
  // The sheet may scroll on a short screen; bring the reason's first cell into view, as the table does.
  useEffect(() => {
    if (selectedReason) firstSelected.current?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedReason]);
  if (cells.length === 0) {
    return <p className="p-3 text-sm text-outline">No quantitative metrics computed for this run.</p>;
  }
  const ordered = METRIC_GROUP_ORDER.flatMap(({ group }) => cells.filter((c) => c.group === group));
  const highlighted = new Set(run.reasons.find((r) => r.code === selectedReason)?.metric_keys ?? []);
  const perColumn = Math.ceil(ordered.length / COLUMNS);
  const firstKey = ordered.find((c) => highlighted.has(c.key))?.key;

  return (
    <div>
      <div className="grid grid-cols-6">
        {Array.from({ length: COLUMNS }, (_, c) => (
          <div key={c} className="min-w-0 border-l border-outline-variant/30 first:border-l-0">
            {ordered.slice(c * perColumn, (c + 1) * perColumn).map((cell) => {
              const selected = highlighted.has(cell.key);
              return (
                <div
                  key={cell.key}
                  ref={cell.key === firstKey ? firstSelected : undefined}
                  data-metric-key={cell.key}
                  title={cell.title}
                  className={`flex items-center justify-between gap-2 h-[22px] px-2 border-b border-outline-variant/15 ${cell.severity ? RULE[cell.severity] : ''} ${selected ? 'bg-surface-container-highest' : ''}`}
                >
                  <span className="min-w-0 text-[11px] text-on-surface-variant">
                    <MetricLabel
                      cell={cell}
                      selected={selected}
                      selectedReason={selectedReason}
                      onSelectReason={onSelectReason}
                    />
                  </span>
                  <span className="flex items-center gap-1.5 font-label font-bold text-[12px] tabular-nums whitespace-nowrap">
                    {cell.old && cell.m && <OldFyChip m={cell.m} compact />}
                    <Value m={cell.m} />
                    <QualityCell m={cell.m} />
                  </span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <MetricNotices cells={cells} oneLine />
    </div>
  );
}
