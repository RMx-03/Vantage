import { useEffect, useRef } from 'react';
import type { ReasonSeverity, ResearchMetric, ResearchRun } from '../../../types/research';
import { QualityDot, SignedValue } from '../../../components/ui';
import { qualityWord } from '../qualityStyles';
import { formatUtcDate } from '../dateFormatters';
import { METRIC_GROUP_ORDER, isDirectionalMetric, type MetricGroup } from '../metricGroups';
import { formatMetricValue } from './formatMetric';
import { SEVERITY_ICON as ICON, metricCells, type MetricCell } from './metricCells';

const FRED_NOTICE =
  'This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.';
const CBOE_NOTICE = 'VIX close: © Cboe, via FRED.';
const VOLATILITY_NOTICE = '* Volatility: 20-session annualized single-security variability; not portfolio risk.';

const RULE: Record<ReasonSeverity, string> = {
  info: 'border-l-2 border-sev-info',
  warning: 'border-l-2 border-sev-warn',
  blocking: 'border-l-2 border-sev-block',
};

const muted = (text: string) => <span className="text-outline font-body font-normal text-[11px]">{text}</span>;

export function Value({ m }: { m: ResearchMetric | null }) {
  // A metric the run never computed is absent, which is not the same as a missing value.
  if (!m) return muted('Not configured');
  const formatted = formatMetricValue(m.value, m.unit);
  if (isDirectionalMetric(m.key)) return <SignedValue value={m.value} formatted={formatted} />;
  return formatted === null ? muted('Unavailable') : <span className="text-on-surface">{formatted}</span>;
}

/** The caution for an old fiscal period; `compact` keeps only the icon visible (the sheet's cells are narrow). */
export function OldFyChip({ m, compact = false }: { m: ResearchMetric; compact?: boolean }) {
  return (
    <span
      title={`Fiscal period ended ${formatUtcDate(m.as_of)}, more than 18 months before this run`}
      className={`inline-flex items-center gap-0.5 border border-sev-warn/40 font-normal text-[9px] uppercase tracking-widest text-sev-warn ${compact ? '' : 'mr-1.5 px-1'}`}
    >
      <span aria-hidden="true" className="material-symbols-outlined text-[11px]">
        history
      </span>
      <span className={compact ? 'sr-only' : ''}>Old FY</span>
    </span>
  );
}

/** The quality dot, and the state in words when it is not fresh. */
export function QualityCell({ m }: { m: ResearchMetric | null }) {
  const quality = m?.quality ?? 'not_configured';
  return (
    <span className="inline-flex items-center gap-1">
      <QualityDot quality={quality} label="Quality" />
      {qualityWord(quality) && (
        <span aria-hidden="true" className="font-label text-[10px] font-normal text-outline">
          {qualityWord(quality)}
        </span>
      )}
    </span>
  );
}

/** A metric's label with its severity icon; a flagged one is a button that selects its reason. */
export function MetricLabel({
  cell: { key, m, severity, reasons },
  selected,
  selectedReason,
  onSelectReason,
}: {
  cell: MetricCell;
  selected: boolean;
  selectedReason: string | null;
  onSelectReason?: (code: string) => void;
}) {
  // A flex row: only the text truncates, so a narrow column never cuts the severity icon.
  const label = (
    <span className="flex min-w-0 items-center gap-1">
      <span className={`truncate ${selected ? 'font-semibold' : ''}`}>{m?.label ?? key}</span>
      {severity && (
        <>
          <span aria-hidden="true" className={`material-symbols-outlined shrink-0 text-[11px] ${ICON[severity][1]}`}>
            {ICON[severity][0]}
          </span>
          <span className="sr-only">{` Flagged by ${reasons.map((r) => r.code).join(', ')}`}</span>
        </>
      )}
    </span>
  );
  return severity && onSelectReason ? (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onSelectReason(selected && selectedReason ? selectedReason : reasons[0].code)}
      className="block w-full text-left hover:underline"
    >
      {label}
    </button>
  ) : (
    label
  );
}

/**
 * The data notices the shown metrics need: FRED and Cboe attribution, and what volatility means.
 * `oneLine` (the sheet) keeps the attribution whole and truncates the volatility note, titled.
 */
export function MetricNotices({ cells, oneLine = false }: { cells: MetricCell[]; oneLine?: boolean }) {
  const macroValued = cells.some((c) => c.m && c.m.value !== null && c.group === 'macro');
  const hasVolatility = cells.some((c) => c.key.includes('volatility'));
  if (!macroValued && !hasVolatility) return null;
  const keep = oneLine ? 'shrink-0' : '';
  return (
    <div
      className={`text-[10px] text-outline font-body ${oneLine ? 'flex gap-x-3 whitespace-nowrap px-2 py-1' : 'mt-2 space-y-0.5 px-2'}`}
    >
      {macroValued && (
        <>
          <p className={keep}>{FRED_NOTICE}</p>
          <p className={keep}>{CBOE_NOTICE}</p>
        </>
      )}
      {hasVolatility && (
        <p className={`italic ${oneLine ? 'min-w-0 truncate' : ''}`} title={oneLine ? VOLATILITY_NOTICE : undefined}>
          {VOLATILITY_NOTICE}
        </p>
      )}
    </div>
  );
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
  const highlighted = new Set(run.reasons.find((r) => r.code === selectedReason)?.metric_keys ?? []);
  const showDelta = previous !== null && !narrow;
  const cells = metricCells(run, previous);
  const firstSelected = useRef<HTMLTableRowElement>(null);
  // A short panel may hide the rows a reason marks; bring the first into view, as Sources does.
  useEffect(() => {
    if (selectedReason) firstSelected.current?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedReason]);

  const sections = METRIC_GROUP_ORDER.filter(({ group }) => !groups || groups.includes(group))
    .map(({ group, heading }) => ({ group, heading, items: cells.filter((c) => c.group === group) }))
    .filter((s) => s.items.length > 0);

  if (sections.length === 0) {
    return <p className="text-sm text-outline">No quantitative metrics computed for this run.</p>;
  }

  const columns = 3 + (narrow ? 0 : 1) + (showDelta ? 1 : 0);
  const firstKey = sections.flatMap((s) => s.items).find((c) => highlighted.has(c.key))?.key;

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
            ...items.map((cell) => {
              const { key, m, severity, title, old, win, delta } = cell;
              const selected = highlighted.has(key);
              return (
                <tr
                  key={key}
                  ref={key === firstKey ? firstSelected : undefined}
                  title={title}
                  className={`border-b border-outline-variant/15 ${selected ? 'bg-surface-container-highest' : ''}`}
                >
                  <td
                    className={`h-[22px] px-2 w-full max-w-0 truncate text-[12px] text-on-surface ${severity ? RULE[severity] : ''}`}
                  >
                    <MetricLabel
                      cell={cell}
                      selected={selected}
                      selectedReason={selectedReason}
                      onSelectReason={onSelectReason}
                    />
                  </td>
                  <td className="px-1.5 text-right font-label font-bold text-[12px] tabular-nums whitespace-nowrap">
                    {old && m && <OldFyChip m={m} />}
                    <Value m={m} />
                  </td>
                  {!narrow && (
                    <td className="px-1.5 text-right font-label text-[10px] text-outline whitespace-nowrap">{win}</td>
                  )}
                  <td className="px-1.5">
                    <QualityCell m={m} />
                  </td>
                  {showDelta && (
                    <td className="px-1.5 text-right font-label text-[10px] text-on-surface-variant tabular-nums whitespace-nowrap">
                      {delta}
                    </td>
                  )}
                </tr>
              );
            }),
          ])}
        </tbody>
      </table>
      <MetricNotices cells={sections.flatMap((s) => s.items)} />
    </div>
  );
}
