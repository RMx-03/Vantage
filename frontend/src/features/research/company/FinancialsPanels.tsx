import { SignedValue } from '../../../components/ui';
import type { CompanyFinancials, FinancialYear, QuarterFigures } from '../../../types/company';
import { formatUtcDate } from '../dateFormatters';
import { Cell } from '../SymbolTable';
import CompanyPanel, { Foot, Note } from './CompanyPanel';
import { growth, money, percent, perShare, sourceName } from './companyFormat';
import { useCompanyPart } from './useCompanyPart';

const Stale = () => <span className="border border-sev-warn/50 bg-sev-warn/10 px-1.5 font-bold text-sev-warn">Stale</span>;

/** Why a company has no figures at all, or null when it has some. */
function absence({ status }: CompanyFinancials, name: string): string | null {
  if (status === 'foreign_format') return `${name} files its accounts in a foreign format, which this page does not read.`;
  if (status === 'none_reported') return 'The SEC has no company accounts for this symbol. A fund, for example, files none.';
  return null;
}

const QUARTER: [key: Exclude<keyof QuarterFigures, 'period_end'>, label: string, format: (v: number) => string][] = [
  ['revenue', 'Revenue', money],
  ['operating_income', 'Operating income', money],
  ['net_income', 'Net income', money],
  ['diluted_eps', 'Diluted EPS', perShare],
];

function QuarterChange({ now, before, format }: { now: number; before: number | null | undefined; format: (v: number) => string }) {
  if (before == null) return 'No figure a year earlier';
  const change = growth(now, before);
  return (
    <>
      {change !== null && <SignedValue value={change} formatted={percent(change)} />} from {format(before)}
    </>
  );
}

export function LatestQuarterPanel({ symbol, name, className }: { symbol: string; name: string; className?: string }) {
  const query = useCompanyPart(symbol, 'financials');
  return (
    <CompanyPanel
      title="Latest quarter"
      icon="event_note"
      what="quarterly figures"
      query={query}
      className={className}
      aux={({ latest_quarter }) => latest_quarter && `ended ${formatUtcDate(latest_quarter.current.period_end)}`}
    >
      {(data) => {
        const { latest_quarter: quarter, newer_report_filed: newer, years } = data;
        if (!quarter) {
          return (
            <Note>
              {newer
                ? `A newer report was filed on ${formatUtcDate(newer)}. The SEC has not published its figures as data yet.`
                : (absence(data, name) ??
                  (years.length ? 'The newest report is the annual one, under Financials.' : 'No quarterly figures found.'))}
            </Note>
          );
        }
        return (
          <>
            <dl className="grid grid-cols-2 gap-px bg-outline-variant/30 border-b border-outline-variant/30">
              {QUARTER.map(([key, label, format]) => {
                const now = quarter.current[key];
                return (
                  <div key={key} className="bg-surface-container-low p-3 font-label min-w-0">
                    <dt className="text-[10px] uppercase tracking-widest text-outline">{label}</dt>
                    {now === null ? (
                      <dd className="mt-1 text-sm text-outline">Not reported</dd>
                    ) : (
                      <>
                        <dd className="mt-1 text-xl font-bold tabular-nums text-on-surface">{format(now)}</dd>
                        <dd className="text-[11px] tabular-nums text-on-surface-variant">
                          <QuarterChange now={now} before={quarter.year_earlier?.[key]} format={format} />
                        </dd>
                      </>
                    )}
                  </div>
                );
              })}
            </dl>
            <Foot>
              Source: {sourceName(data.provider)} · 10-Q filed {formatUtcDate(quarter.filed)} · compared with the same quarter a
              year earlier
            </Foot>
          </>
        );
      }}
    </CompanyPanel>
  );
}

type Line = Exclude<keyof FinancialYear, 'period_end' | 'filed'>;
/** The accounts' lines in order; `group` starts a new block of them. */
const LINES: { key: Line; label: string; group?: boolean }[] = [
  { key: 'revenue', label: 'Revenue' },
  { key: 'gross_profit', label: 'Gross profit' },
  { key: 'operating_income', label: 'Operating income' },
  { key: 'net_income', label: 'Net income' },
  { key: 'diluted_eps', label: 'Diluted EPS' },
  { key: 'operating_cash_flow', label: 'Operating cash flow', group: true },
  { key: 'capital_spending', label: 'Capital spending' },
  { key: 'total_assets', label: 'Total assets', group: true },
  { key: 'equity', label: 'Shareholders’ equity' },
  { key: 'cash', label: 'Cash' },
];
const YEAR_END = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', year: 'numeric' });
const YEAR = 366 * 24 * 3_600_000;

/** Growth over the year before; none when a year is missing in between. */
function yearGrowth(years: FinancialYear[], i: number) {
  const [now, before] = [years[i], years[i - 1]];
  // A fiscal year of 53 weeks is a few days longer than a calendar year.
  const next = before && Date.parse(now.period_end) - Date.parse(before.period_end) < YEAR * 1.1;
  return next ? growth(now.revenue, before.revenue) : null;
}

// The name column stays while a phone scrolls the years.
const NAME = 'sticky left-0 bg-surface-container-low text-left font-normal px-3 min-w-32';

function YearsTable({ years, name }: { years: FinancialYear[]; name: string }) {
  const never = LINES.filter(({ key }) => years.every((y) => y[key] === null));
  const shown = LINES.filter((line) => !never.includes(line));
  const ratio = (label: string, value: (i: number) => number | null, signed: boolean) => (
    <tr key={label} className="h-6 text-xs text-outline">
      <th scope="row" className={NAME}>
        {label}
      </th>
      {years.map((y, i) => {
        const v = value(i);
        return (
          <td key={y.period_end} className="px-3 text-right">
            <Cell missing={v === null}>{v !== null && (signed ? <SignedValue value={v} formatted={percent(v)} /> : percent(v))}</Cell>
          </td>
        );
      })}
    </tr>
  );
  return (
    <>
      <div
        role="group"
        aria-label="Financials by fiscal year"
        tabIndex={0}
        // Right to left only to start a phone at the last column, the newest year.
        className="overflow-x-auto [direction:rtl]"
      >
        <table className="[direction:ltr] w-full border-collapse font-label text-[13px] tabular-nums whitespace-nowrap">
          <thead>
            <tr className="h-8 text-[10px] uppercase tracking-widest text-outline">
              <th scope="col" className={`${NAME} font-medium`}>
                Fiscal year ends
              </th>
              {years.map((y) => (
                <th key={y.period_end} scope="col" className="px-3 text-right font-medium">
                  {YEAR_END.format(new Date(y.period_end))}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.flatMap(({ key, label, group }) => [
              <tr key={key} className={`h-8 border-t ${group ? 'border-outline-variant' : 'border-outline-variant/20'}`}>
                <th scope="row" className={`${NAME} font-bold text-on-surface`}>
                  {label}
                </th>
                {years.map((y, i) => {
                  const v = y[key];
                  return (
                    <td
                      key={y.period_end}
                      className={`px-3 text-right ${i === years.length - 1 ? 'font-bold text-on-surface' : 'text-on-surface-variant'}`}
                    >
                      <Cell missing={v === null}>{v !== null && (key === 'diluted_eps' ? perShare : money)(v)}</Cell>
                    </td>
                  );
                })}
              </tr>,
              key === 'revenue' && ratio('Growth', (i) => yearGrowth(years, i), true),
              key === 'net_income' &&
                years.some((y) => y.revenue !== null) &&
                ratio(
                  'Net margin',
                  (i) => {
                    const { net_income, revenue } = years[i];
                    return net_income !== null && revenue !== null && revenue > 0 ? net_income / revenue : null;
                  },
                  false,
                ),
            ])}
          </tbody>
        </table>
      </div>
      {never.length > 0 && (
        <p className="border-t border-outline-variant px-3 py-2 font-label text-xs text-on-surface-variant">
          Not reported by {name}: {never.map(({ label }) => (label === 'Diluted EPS' ? label : label.toLowerCase())).join(', ')}
        </p>
      )}
    </>
  );
}

export function FinancialsPanel({ symbol, name, className }: { symbol: string; name: string; className?: string }) {
  const query = useCompanyPart(symbol, 'financials');
  return (
    <CompanyPanel
      title="Financials"
      icon="account_balance"
      what="annual figures"
      query={query}
      className={className}
      aux={({ years, stale }) =>
        years.length > 0 && (
          <>
            {stale && <Stale />}
            <span>{years.length === 1 ? 'one fiscal year' : `${years.length} fiscal years`}</span>
          </>
        )
      }
    >
      {(data) => {
        const { years } = data;
        if (!years.length) return <Note>{absence(data, name) ?? 'No annual figures found.'}</Note>;
        const eps = years.map((y) => y.diluted_eps);
        const notes = [
          `Source: ${sourceName(data.provider)}`,
          `newest 10-K filed ${formatUtcDate(years[years.length - 1].filed)}`,
          eps.includes(null) && eps.some((v) => v !== null) && 'EPS only for the years in the newest 10-K, so a share split cannot distort it',
          data.cash_includes_restricted && 'cash includes restricted cash',
        ];
        return (
          <>
            <YearsTable years={years} name={name} />
            <Foot>{notes.filter(Boolean).join(' · ')}</Foot>
          </>
        );
      }}
    </CompanyPanel>
  );
}
