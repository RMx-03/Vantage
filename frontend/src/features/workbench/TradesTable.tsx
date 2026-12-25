import { FigureTable } from '../../components/ui';
import type { SimulatedTrade } from '../../types/experiments';
import { formatUtcDate } from '../research/dateFormatters';
import { num } from './format';

const SHOWN = 200;

export default function TradesTable({
  trades,
  total = trades.length,
}: {
  trades: SimulatedTrade[];
  total?: number;
}) {
  const shown = Math.min(SHOWN, trades.length);
  if (trades.length === 0)
    return <p className="text-sm text-on-surface-variant font-body">The simulation made no position changes.</p>;
  return (
    <div className="flex flex-col gap-2">
      {total > shown && (
        <p className="font-label text-xs text-on-surface-variant">
          Showing {shown} of {total.toLocaleString('en-US')} simulated fills.{' '}
          {total > trades.length
            ? `Saved results and exports hold the first ${trades.length.toLocaleString('en-US')}.`
            : 'The CSV export has all of them.'}
        </p>
      )}
      <FigureTable
        caption="Simulated trades"
        head={['Session', 'Symbol', 'Share change', 'Fill price', 'Notional']}
        text={2}
        rows={trades
          .slice(0, SHOWN)
          .map((t) => [formatUtcDate(t.session), t.symbol, num(t.shares, 4), num(t.price), num(t.notional)])}
      />
    </div>
  );
}
