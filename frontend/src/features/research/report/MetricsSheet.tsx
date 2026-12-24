import { useEffect, useRef, type CSSProperties } from 'react';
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

/**
 * Mode C's metrics: every metric once, in a dense key/value grid of four to six columns (by the
 * sheet's own width and the window's height), filled column by column in group order. Window and
 * Δ prev live in each cell's title.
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
  const rowsFor = (columns: number) => Math.ceil(ordered.length / columns);
  const firstKey = ordered.find((c) => highlighted.has(c.key))?.key;

  // Columns of at least 285 px, down to 4 of them: every name but one then fits, with room for fonts
  // that draw wider on another system.
  // Not on a short window, where the extra rows would push the chart below out of view.
  const rows = { '--rows-4': rowsFor(4), '--rows-5': rowsFor(5), '--rows-6': rowsFor(6) } as CSSProperties;

  return (
    <div>
      {/* Each cell draws the line on its right; the last column's falls outside and is clipped. */}
      <div className="@container overflow-hidden">
        <div
          style={rows}
          className="-mr-px grid grid-flow-col auto-cols-fr grid-rows-[repeat(var(--rows-6),auto)] [@media(min-height:730px)]:@max-[1710px]:grid-rows-[repeat(var(--rows-5),auto)] [@media(min-height:730px)]:@max-[1425px]:grid-rows-[repeat(var(--rows-4),auto)]"
        >
          {ordered.map((cell) => {
            const selected = highlighted.has(cell.key);
            return (
              <div
                key={cell.key}
                ref={cell.key === firstKey ? firstSelected : undefined}
                data-metric-key={cell.key}
                title={cell.title}
                className={`min-w-0 flex items-center justify-between gap-2 h-[22px] px-2 border-b border-b-outline-variant/15 border-r border-r-outline-variant/30 ${cell.severity ? RULE[cell.severity] : ''} ${selected ? 'bg-surface-container-highest' : ''}`}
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
      </div>
      <MetricNotices cells={cells} compact />
    </div>
  );
}
