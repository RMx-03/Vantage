import { FigureTable } from '../../components/ui';
import type { SimulationMetrics } from '../../types/experiments';
import { formatUtcDate } from '../research/dateFormatters';
import { num, pct, signedPct } from './format';

const day = (date: string | null | undefined) => (date ? formatUtcDate(date) : '—');

const ROWS: [string, (m: SimulationMetrics) => string][] = [
  ['Total return', (m) => signedPct(m.total_return)],
  ['CAGR', (m) => signedPct(m.cagr)],
  ['Volatility', (m) => pct(m.volatility)],
  ['Sharpe (0% risk-free)', (m) =>
    m.sharpe === null ? `Not available: ${m.sharpe_note ?? 'no reason given'}` : num(m.sharpe)],
  ['Max drawdown', (m) => pct(m.max_drawdown)],
  ['Drawdown from', (m) => day(m.max_drawdown_start)],
  ['Drawdown to', (m) => day(m.max_drawdown_end)],
  ['Turnover', (m) => `${num(m.turnover)}×`],
  ['Costs', (m) => pct(m.costs)],
  ['Exposure', (m) => pct(m.exposure)],
  ['Sessions', (m) => num(m.sessions, 0)],
];

export default function MetricsTable({
  caption = 'Metrics',
  columns,
}: {
  caption?: string;
  columns: { name: string; metrics: SimulationMetrics | null | undefined }[];
}) {
  return (
    <FigureTable
      caption={caption}
      head={['Measure', ...columns.map((c) => c.name)]}
      rows={ROWS.map(([label, show]) => [label, ...columns.map((c) => (c.metrics ? show(c.metrics) : '—'))])}
    />
  );
}
