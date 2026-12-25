import { useState } from 'react';
import { formatUtcDate } from '../../features/research/dateFormatters';
import FigureTable from './FigureTable';
import MicroLabel from './MicroLabel';

export interface ChartSeries {
  name: string;
  values: (number | null)[];
}

// Dash patterns keep series apart without relying on colour alone.
const STYLES = [
  { className: 'stroke-primary', dash: undefined },
  { className: 'stroke-outline', dash: '6 4' },
  { className: 'stroke-sev-info', dash: '2 3' },
  { className: 'stroke-primary-dim', dash: '10 3 2 3' },
];
const WIDTH = 600;
const HEIGHT = 220;
/** Grid lines, from the highest value down to the lowest. */
const TICKS = [0, 1 / 3, 2 / 3, 1];

const finite = (v: number | null | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v);

/** One SVG path per series; a missing value starts a new segment, never a bridge. */
function pathFor(values: (number | null)[], x: (i: number) => number, y: (v: number) => number) {
  let d = '';
  let drawing = false;
  values.forEach((v, i) => {
    if (!finite(v)) {
      drawing = false;
      return;
    }
    d += `${drawing ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    drawing = true;
  });
  return d;
}

export default function LineChart({
  title,
  dates,
  series,
  format,
  fill = false,
}: {
  title: string;
  dates: string[];
  series: ChartSeries[];
  format: (n: number) => string;
  /** Takes the height of its box in place of a fixed one. */
  fill?: boolean;
}) {
  const [showTable, setShowTable] = useState(false);
  const all = series.flatMap((s) => s.values.filter(finite));
  const lo = all.length ? Math.min(...all) : 0;
  const hi = all.length ? Math.max(...all) : 1;
  const span = hi - lo || 1;
  const x = (i: number) => (dates.length > 1 ? (i / (dates.length - 1)) * WIDTH : WIDTH / 2);
  const y = (v: number) => HEIGHT - ((v - lo) / span) * HEIGHT;
  const middle = dates.length > 2 && dates[Math.floor(dates.length / 2)];

  return (
    <figure className={`flex flex-col gap-3 ${fill ? 'min-h-full' : ''}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {series.map((s, i) => (
          <span key={s.name} className="flex items-center gap-2">
            <svg aria-hidden="true" width="24" height="8">
              <line
                x1="0"
                y1="4"
                x2="24"
                y2="4"
                strokeWidth="2"
                strokeDasharray={STYLES[i % STYLES.length].dash}
                className={STYLES[i % STYLES.length].className}
              />
            </svg>
            <MicroLabel>{s.name}</MicroLabel>
          </span>
        ))}
        <button
          type="button"
          aria-pressed={showTable}
          onClick={() => setShowTable((v) => !v)}
          className={`ml-auto h-6 px-2 border font-label text-[10px] uppercase tracking-widest transition-colors ${
            showTable
              ? 'border-outline bg-surface-container-highest text-on-surface'
              : 'border-outline-variant text-on-surface-variant hover:border-outline hover:text-on-surface'
          }`}
        >
          Data table
        </button>
      </div>
      {showTable ? (
        <div className={fill ? '' : 'max-h-72 overflow-auto'}>
          <FigureTable
            caption={title}
            head={['Date', ...series.map((s) => s.name)]}
            rows={dates.map((date, i) => [
              formatUtcDate(date),
              ...series.map(({ values }) => {
                const v = values[i];
                return finite(v) ? format(v) : '—';
              }),
            ])}
          />
        </div>
      ) : (
        <div className="flex-1 grid grid-cols-[auto_minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto] gap-x-2 gap-y-1">
          {/* Each label sits on its line. */}
          <div className="flex flex-col justify-between text-right -my-2">
            {TICKS.map((t) => (
              <MicroLabel key={t} className="leading-4 tabular-nums">{format(hi - t * (hi - lo))}</MicroLabel>
            ))}
          </div>
          {/* The drawing is absolute, so its size never feeds back into the box it fills. */}
          <div className={`relative ${fill ? 'min-h-32' : 'h-56 sm:h-72'}`}>
            <svg
              role="img"
              aria-label={title}
              viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
              preserveAspectRatio="none"
              className="absolute inset-0 w-full h-full overflow-visible"
            >
              {TICKS.map((t) => (
                <line
                  key={t}
                  x1={0}
                  x2={WIDTH}
                  y1={t * HEIGHT}
                  y2={t * HEIGHT}
                  vectorEffect="non-scaling-stroke"
                  className="stroke-surface-container-highest"
                />
              ))}
              {series.map((s, i) => (
                <path
                  key={s.name}
                  data-series={s.name}
                  d={pathFor(s.values, x, y)}
                  fill="none"
                  strokeWidth="1.6"
                  vectorEffect="non-scaling-stroke"
                  strokeDasharray={STYLES[i % STYLES.length].dash}
                  className={STYLES[i % STYLES.length].className}
                />
              ))}
            </svg>
          </div>
          <div className="col-start-2 flex justify-between pt-1">
            {[dates[0], middle, dates.length > 1 && dates[dates.length - 1]].map(
              (date) => date && <MicroLabel key={date}>{formatUtcDate(date)}</MicroLabel>,
            )}
          </div>
        </div>
      )}
    </figure>
  );
}
