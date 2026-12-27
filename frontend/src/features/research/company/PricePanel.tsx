import { useSearchParams } from 'react-router-dom';
import { LineChart, SignedValue } from '../../../components/ui';
import { useUpdateSearch } from '../../../lib/searchParams';
import type { CompanyPrices } from '../../../types/company';
import { formatUtcDate } from '../dateFormatters';
import { finite, rebase } from '../report/priceWindow';
import CompanyPanel, { Foot, Note } from './CompanyPanel';
import { percent, perShare, readFrom } from './companyFormat';
import { useCompanyPart } from './useCompanyPart';

const PERIODS = { '3M': 3, '1Y': 12, '3Y': 36, '5Y': 60 };
type Period = keyof typeof PERIODS;
const WEEK = 7 * 24 * 3_600_000;

function monthsBefore(day: string, months: number): string {
  const date = new Date(day);
  date.setUTCMonth(date.getUTCMonth() - months);
  return date.toISOString().slice(0, 10);
}

/** The chosen period, cut from the one download, as the change since its first close. */
function cut({ symbol, sessions, closes, spy_closes }: CompanyPrices, period: Period) {
  const from = monthsBefore(sessions[sessions.length - 1], PERIODS[period]);
  const start = sessions.findIndex((day, i) => day >= from && finite(closes[i]));
  if (start < 0) return null;
  const series = [{ name: symbol, values: rebase(closes.slice(start)) }];
  if (spy_closes) series.push({ name: 'SPY', values: rebase(spy_closes.slice(start)) });
  return {
    dates: sessions.slice(start),
    series,
    // A company listed later than the period starts has less to show than the button says.
    shorter: Date.parse(sessions[start]) - Date.parse(from) > WEEK,
  };
}

function PriceChart({ data, period }: { data: CompanyPrices; period: Period }) {
  const shown = cut(data, period);
  if (!shown) return <Note>No closing prices in this period.</Note>;
  const { dates, series, shorter } = shown;
  const start = formatUtcDate(dates[0]);
  return (
    <div className="p-3 flex flex-col gap-3">
      <p className="font-label text-xs text-on-surface-variant flex flex-wrap gap-x-4 gap-y-1">
        <span>
          {shorter ? `Prices start on ${start}. Change since then` : `Change since ${start}`}, dividends included
        </span>
        {series.map(({ name, values }) => {
          const last = values.findLast(finite) ?? null;
          return (
            <span key={name} className="font-bold tabular-nums">
              {name} <SignedValue value={last} formatted={last === null ? null : percent(last)} />
            </span>
          );
        })}
      </p>
      <LineChart
        title={`Change in ${series.map((s) => s.name).join(' and ')} since ${start}`}
        dates={dates}
        series={series}
        format={percent}
      />
    </div>
  );
}

/** Up to five years of closes against SPY. */
export default function PricePanel({ symbol, className }: { symbol: string; className?: string }) {
  const query = useCompanyPart(symbol, 'prices');
  // In the url, so the period survives leaving the page, Back and reload.
  const chosen = useSearchParams()[0].get('period') ?? '';
  const period = Object.hasOwn(PERIODS, chosen) ? (chosen as Period) : '1Y';
  const updateSearch = useUpdateSearch();
  return (
    <CompanyPanel
      title="Price"
      icon="show_chart"
      what="price history"
      query={query}
      className={className}
      aux={({ sessions, closes }) => {
        const last = closes.findLastIndex(finite);
        return (
          <>
            {last >= 0 && (
              <span className="shrink-0">
                <b className="text-[13px] text-on-surface">{perShare(closes[last]!)}</b>
                {/* A phone has no room for it; the chart's last date says the same. */}
                <span className="max-sm:hidden"> close, {formatUtcDate(sessions[last])}</span>
              </span>
            )}
            <span role="group" aria-label="Period" className="flex gap-0.5 shrink-0">
              {(Object.keys(PERIODS) as Period[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={p === period}
                  onClick={() => updateSearch((params) => params.set('period', p))}
                  className={`px-2 h-6 border ${
                    p === period
                      ? 'border-outline text-on-surface bg-surface-container-highest'
                      : 'border-outline-variant/40 text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {p}
                </button>
              ))}
            </span>
          </>
        );
      }}
    >
      {(data) => (
        <>
          <PriceChart data={data} period={period} />
          <Foot>{readFrom(data)} · daily closes, adjusted for splits and dividends</Foot>
        </>
      )}
    </CompanyPanel>
  );
}
