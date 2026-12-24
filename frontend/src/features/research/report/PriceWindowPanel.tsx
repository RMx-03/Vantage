import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useUpdateSearch } from '../../../lib/searchParams';
import { ApiError, getPriceWindow } from '../../../api/researchRuns';
import QualityDot from '../../../components/ui/QualityDot';
import SignedValue from '../../../components/ui/SignedValue';
import type { ContextStatus, PriceWindow, ResearchRun, SourceType } from '../../../types/research';
import { qualityWord } from '../qualityStyles';
import { evidenceFacts } from './evidence';
import { formatMetricValue } from './formatMetric';
import { coverageSpan, finite, markerGroups, maxDrawdown, rebase } from './priceWindow';
import ReportPanel from './ReportPanel';
import type { EvidenceFacts } from './useReportSelection';

type Mode = 'relative' | 'price';

const UNAVAILABLE = 'No price data was saved for this run.';
const LOAD_FAILED = 'The price data could not be loaded.';
// The policy's INSUFFICIENT_PRICE_HISTORY wording (backend/app/services/policy.py).
const INSUFFICIENT = 'Fewer than 21 daily sessions are available for metric calculation.';

const DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const day = (date: string) => DAY.format(new Date(`${date}T00:00:00Z`));
const pct = (v: number | null | undefined) =>
  finite(v) ? formatMetricValue(v, 'ratio')!.replace(/^-/, '−') : 'Unavailable';
const whole = new Intl.NumberFormat('en-US');
// A context series' words come from its stored status, never from whether a series arrived.
const absence = (status: ContextStatus) =>
  status === 'available' ? null : status === 'not_requested' ? 'Not configured' : 'Unavailable';

// Dash pattern, colour and a written label per series: colour is never the only cue.
const SERIES = {
  symbol: { className: 'stroke-on-surface', dash: undefined, width: 1.8 },
  market: { className: 'stroke-outline', dash: '5 4', width: 1.2 },
  sector: { className: 'stroke-sev-info', dash: '1 3', width: 1.3 },
  drawdown: { className: 'stroke-neg', dash: '4 3', width: 1.2 },
};
type SeriesStyle = (typeof SERIES)[keyof typeof SERIES];

// Evidence lanes: row, colour, and the lane's written name beside it.
const LANES: Record<SourceType, { row: number; fill: string; lane: string; one: string; many: string }> = {
  news: { row: 0, fill: 'fill-ev-news', lane: 'news', one: 'News item', many: 'News items' },
  filing: { row: 1, fill: 'fill-ev-filing', lane: 'filing', one: 'SEC filing', many: 'SEC filings' },
  insider_transaction: {
    row: 2,
    fill: 'fill-ev-insider',
    lane: 'insider',
    one: 'Insider filing',
    many: 'Insider filings',
  },
};

/** One path per series; a missing value starts a new segment, never a bridge (as in LineChart). */
function pathFor(values: readonly (number | null)[], x: (i: number) => number, y: (v: number) => number) {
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

/** The run's max_drawdown_20, located on the chart: its last 21 closes, and only if the run computed it. */
function runDrawdown(run: ResearchRun, closes: readonly number[]) {
  const metric = run.metrics.find((m) => m.key === 'max_drawdown_20')?.value;
  if (metric == null || closes.length < 21) return null;
  const start = closes.length - 21;
  const dd = maxDrawdown(closes.slice(start));
  return dd && { ...dd, peak: dd.peak + start, trough: dd.trough + start };
}

function Swatch({ style }: { style: SeriesStyle }) {
  return (
    <svg aria-hidden="true" width="18" height="6">
      <line x1="0" y1="3" x2="18" y2="3" strokeWidth="2" strokeDasharray={style.dash} className={style.className} />
    </svg>
  );
}

/** The price chart panel. Its own query, so a missing or failed window never blocks the report. */
export default function PriceWindowPanel({
  run,
  selectedEvidence,
  onSelectEvidence,
  fit = false,
}: {
  run: ResearchRun;
  selectedEvidence: string | null;
  onSelectEvidence: (id: string, facts: EvidenceFacts) => void;
  fit?: boolean;
}) {
  // In the url, so the mode survives leaving the page, Back and reload; Relative is the default.
  const [params] = useSearchParams();
  const mode: Mode = params.get('chart') === 'price' ? 'price' : 'relative';
  const updateSearch = useUpdateSearch();
  const setMode = (m: Mode) => updateSearch((p) => (m === 'price' ? p.set('chart', m) : p.delete('chart')));
  // Only a finished run with a snapshot has a stored window; asking for any other would 404.
  const enabled = run.workflow_status === 'succeeded' && run.snapshot !== null;
  const query = useQuery({
    queryKey: ['research-run', run.run_id, 'price-window'],
    queryFn: () => getPriceWindow(run.run_id),
    enabled,
    staleTime: Infinity, // snapshots are immutable
    retry: (count, error) => count < 1 && !(error instanceof ApiError && error.status < 500),
  });
  const data = enabled && query.data?.sessions.length ? query.data : null;
  const pending = enabled && query.isPending;
  // Only a 404 says that nothing was saved; after any other failure the window may well exist.
  const failed = enabled && query.isError && !(query.error instanceof ApiError && query.error.status === 404);

  return (
    <ReportPanel
      title={data ? `Price · ${data.sessions.length} sessions` : 'Price'}
      icon="show_chart"
      fit={fit}
      aux={
        data && (
          <div role="group" aria-label="Chart mode" className="flex gap-0.5">
            {(['relative', 'price'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={`px-1.5 border font-label text-[9px] uppercase tracking-widest ${
                  mode === m
                    ? 'border-outline text-on-surface bg-surface-container-highest'
                    : 'border-outline-variant/40 text-outline hover:text-on-surface'
                }`}
              >
                {m === 'relative' ? 'Relative' : 'Price'}
              </button>
            ))}
          </div>
        )
      }
    >
      {/* The same box in every state, so the report never shifts when the query settles. */}
      <div data-testid="price-window-body" className={`flex flex-col ${fit ? 'min-h-full' : 'h-[300px]'}`}>
        {data ? (
          <PriceChart
            run={run}
            window={data}
            mode={mode}
            selectedEvidence={selectedEvidence}
            onSelectEvidence={onSelectEvidence}
          />
        ) : (
          <p className="text-sm text-outline">
            {pending ? 'Loading price window…' : failed ? LOAD_FAILED : UNAVAILABLE}
          </p>
        )}
        {failed && !data && (
          <button
            type="button"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
            className="self-start mt-3 px-3 h-8 border border-outline-variant bg-surface-container-low font-label text-[11px] uppercase tracking-widest text-on-surface-variant hover:text-on-surface hover:border-outline disabled:opacity-50 transition-colors"
          >
            Try again
          </button>
        )}
      </div>
    </ReportPanel>
  );
}

function PriceChart({
  run,
  window: w,
  mode,
  selectedEvidence,
  onSelectEvidence,
}: {
  run: ResearchRun;
  window: PriceWindow;
  mode: Mode;
  selectedEvidence: string | null;
  onSelectEvidence: (id: string, facts: EvidenceFacts) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 600, height: 220 });
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return; // jsdom: keep the default size
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setSize({ width, height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const dates = w.sessions.map((s) => s.date);
  const closes = w.sessions.map((s) => s.close);
  const n = dates.length;
  const sectorName = w.sector_symbol ?? 'Sector';
  const marketAbsent = absence(w.market_status);
  const sectorAbsent = absence(w.sector_status);
  const rel = {
    symbol: rebase(closes),
    market: !marketAbsent && w.market ? rebase(w.market.closes) : null,
    sector: !sectorAbsent && w.sector ? rebase(w.sector.closes) : null,
  };
  const dd = runDrawdown(run, closes);
  const groups = markerGroups(run.sources, dates);
  const band = coverageSpan(dates, run.snapshot?.news_coverage_start, run.snapshot?.news_coverage_end);
  // The stored grades, in words when they are not fresh (the dot gives the colour).
  const quality = (
    [
      ['Prices', w.price_quality],
      ['Volume', w.volume_quality],
    ] as const
  ).filter(([, q]) => qualityWord(q));

  // Geometry after the mockup: price area, three evidence lanes, volume pane, date labels.
  const W = Math.max(200, Math.floor(size.width));
  const H = Math.max(100, Math.floor(size.height));
  const PL = 2;
  const PR = 44;
  // Below 180 px the lanes and volume pane shrink with the box, so the price lines keep room;
  // from 180 px up the geometry is fixed. A lane never drops below 11 px, so counts stay legible.
  const shrink = Math.min(1, H / 180);
  const pitch = Math.max(11, Math.round(13 * shrink)); // one evidence lane; its marker is 2 px shorter
  const vb1 = H - 14;
  const vb0 = vb1 - Math.max(8, Math.round(Math.max(18, Math.round(H * 0.13)) * shrink));
  const laneTop = vb0 - (3 * pitch + 3);
  const y0 = 6;
  const y1 = laneTop - 6;
  const step = (W - PL - PR) / Math.max(1, n - 1);
  const x = (i: number) => PL + i * step;
  const shown = (
    mode === 'relative' ? [...rel.symbol, ...(rel.market ?? []), ...(rel.sector ?? [])] : closes
  ).filter(finite);
  const lo = Math.min(...shown);
  const hi = Math.max(...shown);
  const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.01 || 0.01;
  const y = (v: number) => y1 - ((v - (lo - pad)) / (hi - lo + 2 * pad)) * (y1 - y0);
  // Whole dollars repeat on a low-priced stock ($3 $3 $4 $4): take the decimals from the tick step.
  const tickStep = (hi - lo) / 3;
  const cents = tickStep >= 1 ? 0 : tickStep >= 0.01 ? 2 : 4;
  const tick = (v: number) =>
    mode === 'relative' ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(1)}%` : `$${v.toFixed(cents)}`;
  const vmax = Math.max(1, ...w.sessions.map((s) => s.volume));
  const barW = Math.max(2, step * 0.55);

  const i = active ?? n - 1;
  const clamp = (k: number) => Math.max(0, Math.min(n - 1, k));
  const onMouseMove = (e: MouseEvent<SVGSVGElement>) => {
    const left = e.currentTarget.getBoundingClientRect().left;
    setActive(clamp(Math.round((e.clientX - left - PL) / step)));
  };
  const onKeyDown = (e: KeyboardEvent<SVGSVGElement>) => {
    const next = ({ ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: n - 1 } as Record<string, number>)[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setActive(clamp(next));
  };
  // A marker stands for every item that day; it selects the first, in the run's source order.
  const select = (id: string) => {
    const source = run.sources.find((s) => s.evidence_id === id);
    if (source) onSelectEvidence(id, evidenceFacts(run, source));
  };

  const legend =
    mode === 'relative'
      ? [
          { label: w.symbol, style: SERIES.symbol, absent: null },
          { label: 'SPY', style: SERIES.market, absent: marketAbsent },
          { label: sectorName, style: SERIES.sector, absent: sectorAbsent },
        ]
      : [
          { label: `${w.symbol} adj. close`, style: SERIES.symbol, absent: null },
          ...(dd ? [{ label: `Max drawdown ${pct(dd.value)}`, style: SERIES.drawdown, absent: null }] : []),
        ];
  const lines =
    mode === 'relative'
      ? [
          { name: sectorName, values: rel.sector, style: SERIES.sector },
          { name: 'SPY', values: rel.market, style: SERIES.market },
          { name: w.symbol, values: rel.symbol, style: SERIES.symbol },
        ]
      : [{ name: w.symbol, values: closes, style: SERIES.symbol }];

  return (
    <>
      <div
        data-testid="price-readout"
        aria-live="polite"
        className="flex flex-wrap gap-x-3 min-h-4 text-[11px] font-label text-on-surface-variant tabular-nums"
      >
        <span className="text-on-surface">{day(dates[i])}</span>
        <span>
          {w.symbol} <b className="text-on-surface">${closes[i].toFixed(2)}</b>{' '}
          <SignedValue value={rel.symbol[i]} formatted={pct(rel.symbol[i])} />
        </span>
        <span>
          SPY{' '}
          {marketAbsent ? (
            <span className="text-outline">{marketAbsent}</span>
          ) : (
            <SignedValue value={rel.market?.[i] ?? null} formatted={pct(rel.market?.[i])} />
          )}
        </span>
        <span>
          {sectorName}{' '}
          {sectorAbsent ? (
            <span className="text-outline">{sectorAbsent}</span>
          ) : (
            <SignedValue value={rel.sector?.[i] ?? null} formatted={pct(rel.sector?.[i])} />
          )}
        </span>
        <span>
          {w.sessions[i].volume === 0 ? 'Vol not reported' : `Vol ${(w.sessions[i].volume / 1e6).toFixed(2)}M`}
        </span>
      </div>
      <div
        data-testid="price-legend"
        className="flex flex-wrap items-center gap-x-3 mt-1 text-[10px] font-label text-outline"
      >
        {legend.map((l) =>
          l.absent ? (
            <span key={l.label}>{`${l.label} ${l.absent}`}</span>
          ) : (
            <span key={l.label} className="flex items-center gap-1">
              <Swatch style={l.style} />
              <span>{l.label}</span>
            </span>
          ),
        )}
        {band && (
          <span className="flex items-center gap-1 text-sev-info">
            <span aria-hidden="true">▒</span>
            <span>{`News coverage ${day(dates[band[0]])} – ${day(dates[band[1]])}`}</span>
          </span>
        )}
        {quality.map(([name, q]) => (
          <span key={name} className="flex items-center gap-1 text-on-surface-variant">
            <QualityDot quality={q} label={name} />
            <span aria-hidden="true">{`${name} ${qualityWord(q)}`}</span>
          </span>
        ))}
      </div>
      {n < 21 && (
        <p className="mt-1 border-l-2 border-sev-block bg-sev-block/10 px-2 py-1 text-[11px] font-label text-sev-block">
          {INSUFFICIENT}
        </p>
      )}
      {/* Never shorter than the chart's 100 px floor: a box that small makes the panel body scroll, never clips.
          The SVG is absolute so its drawn size never feeds back into the box it is measured from. */}
      <div ref={box} className="relative flex-1 min-h-[100px] w-full mt-1">
        <svg
          role="group"
          aria-label={`${w.symbol} price window, ${n} sessions, with SPY, ${sectorName}, volume and evidence markers. Arrow keys read each session.`}
          tabIndex={0}
          width={W}
          height={H}
          onMouseMove={onMouseMove}
          onMouseLeave={() => setActive(null)}
          onKeyDown={onKeyDown}
          className="absolute left-0 top-0 block focus:outline focus:outline-1 focus:outline-outline font-label text-[9px]"
        >
          {band && (
            <rect
              data-band="news-coverage"
              data-from={dates[band[0]]}
              data-to={dates[band[1]]}
              x={x(band[0]) - 4}
              y={y0}
              width={x(band[1]) - x(band[0]) + 8}
              height={vb1 - y0}
              opacity={0.08}
              className="fill-sev-info"
            />
          )}
          {[0, 1, 2, 3].map((k) => {
            const v = lo + ((hi - lo) * k) / 3;
            return (
              <g key={k}>
                <line x1={PL} x2={W - PR} y1={y(v)} y2={y(v)} className="stroke-surface-container-highest" />
                <text x={W - PR + 5} y={y(v) + 3} className="fill-outline">
                  {tick(v)}
                </text>
              </g>
            );
          })}
          {mode === 'relative' && (
            <line x1={PL} x2={W - PR} y1={y(0)} y2={y(0)} strokeDasharray="2 3" className="stroke-outline-variant" />
          )}
          {Object.values(LANES).map((l) => (
            <text key={l.lane} x={W - PR + 12} y={laneTop + l.row * pitch + pitch - 4} className="fill-outline">
              {l.lane}
            </text>
          ))}
          {w.sessions.map((s, k) => {
            const h = ((vb1 - vb0) * s.volume) / vmax;
            // A missing volume gets a short warning tick, so the gap never reads as a quiet day.
            if (s.volume === 0) {
              return (
                <rect key={s.date} x={x(k) - barW / 2} y={vb1 - 2} width={barW} height={2} className="fill-sev-warn" />
              );
            }
            return (
              <rect
                key={s.date}
                x={x(k) - barW / 2}
                y={vb1 - h}
                width={barW}
                height={h}
                className="fill-surface-container-highest"
              />
            );
          })}
          <text x={W - PR + 5} y={vb0 + 8} className="fill-outline">
            vol
          </text>
          {lines.map(
            (l) =>
              l.values && (
                <path
                  key={l.name}
                  data-series={l.name}
                  d={pathFor(l.values, x, y)}
                  fill="none"
                  strokeWidth={l.style.width}
                  strokeDasharray={l.style.dash}
                  strokeLinecap="round"
                  className={l.style.className}
                />
              ),
          )}
          {mode === 'price' && dd && (
            <g>
              <line
                data-series="max-drawdown"
                data-value={dd.value}
                data-from={dates[dd.peak]}
                data-to={dates[dd.trough]}
                x1={x(dd.peak)}
                y1={y(closes[dd.peak])}
                x2={x(dd.trough)}
                y2={y(closes[dd.trough])}
                strokeWidth={SERIES.drawdown.width}
                strokeDasharray={SERIES.drawdown.dash}
                className={SERIES.drawdown.className}
              />
              <text x={x(dd.trough) - 4} y={y(closes[dd.trough]) + 12} textAnchor="end" className="fill-neg">
                {pct(dd.value)}
              </text>
            </g>
          )}
          {[0, Math.floor((n - 1) / 2), n - 1].map((k, j) => (
            <text
              key={j}
              x={x(k)}
              y={H - 2}
              textAnchor={j === 0 ? 'start' : j === 2 ? 'end' : 'middle'}
              className="fill-outline"
            >
              {day(dates[k])}
            </text>
          ))}
          {active !== null && <line x1={x(i)} x2={x(i)} y1={y0} y2={vb1} className="stroke-outline" />}
          {groups.map((g) => {
            const lane = LANES[g.type] ?? LANES.news;
            const cx = x(g.index);
            const cy = laneTop + lane.row * pitch;
            const on = g.items.some((e) => e.evidence_id === selectedEvidence);
            const label = `${g.items.length} ${g.items.length === 1 ? lane.one : lane.many} on ${day(dates[g.index])}`;
            return (
              <g
                key={`${g.index}|${g.type}`}
                role="button"
                tabIndex={0}
                aria-label={label}
                aria-pressed={on}
                className="cursor-pointer"
                onClick={() => select(g.items[0].evidence_id)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== ' ') return;
                  e.preventDefault();
                  select(g.items[0].evidence_id);
                }}
              >
                <title>{label}</title>
                <rect
                  x={cx - 6}
                  y={cy}
                  width={12}
                  height={pitch - 2}
                  strokeWidth={1.5}
                  className={`${lane.fill} ${on ? 'stroke-on-surface' : 'stroke-transparent'}`}
                />
                <text x={cx} y={cy + pitch - 4} textAnchor="middle" className="fill-surface font-bold">
                  {g.items.length}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <table className="sr-only">
        <caption>{`${w.symbol} price window, ${n} sessions`}</caption>
        <thead>
          <tr>
            {[
              'Date',
              `${w.symbol} adj. close`,
              `${w.symbol} vs first session`,
              'SPY vs first session',
              `${sectorName} vs first session`,
              'Volume',
            ].map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {w.sessions.map((s, k) => (
            <tr key={s.date}>
              <td>{s.date}</td>
              <td>${s.close.toFixed(2)}</td>
              <td>{pct(rel.symbol[k])}</td>
              <td>{marketAbsent ?? pct(rel.market?.[k])}</td>
              <td>{sectorAbsent ?? pct(rel.sector?.[k])}</td>
              <td>{s.volume === 0 ? 'Not reported' : whole.format(s.volume)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
