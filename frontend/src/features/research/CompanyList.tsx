import { useMemo, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Company } from '../../api/companies';
import { ApiError } from '../../api/researchRuns';
import { matchRank, tickerFor, useCompanies } from './companies';
import { formatUtcDate } from './dateFormatters';
import ListBox, { ScrollRows, type ListSize } from './ListBox';
import { useListFilter } from './useListFilter';

// By the table's own width, since the sidebar takes a share of the window.
const WIDE_ONLY = 'hidden @3xl:table-cell';
const PAD = 'px-1.5 @3xl:px-3';

/** That very ticker first, then tickers that start with the text, then names and industries. */
function matching(companies: readonly Company[], filter: string): readonly Company[] {
  const text = filter.trim().toLowerCase();
  if (!text) return companies;
  const groups: Company[][] = [[], [], []];
  for (const company of companies) {
    const [ticker, name, , industry, , others] = company;
    const rank = matchRank([ticker, ...others], name, text) ?? (industry?.toLowerCase().includes(text) ? 2 : null);
    if (rank !== null) groups[rank].push(company);
  }
  return groups.flat();
}

function Detail({ value }: { value: string | null }) {
  if (value) return <span title={value}>{value}</span>;
  return (
    <span className="text-outline">
      <span aria-hidden="true">—</span>
      <span className="sr-only">Unavailable</span>
    </span>
  );
}

function CompanyTable({
  companies,
  rows,
  filter,
  onOpened,
}: {
  companies: readonly Company[];
  /** How many are drawn. */
  rows: number;
  filter: string;
  onOpened: () => void;
}) {
  const navigate = useNavigate();
  const typed = filter.trim().toUpperCase();
  return (
    <table className="w-full table-fixed border-collapse" aria-rowcount={companies.length + 1}>
      <thead className="sticky top-0 bg-surface-container-low">
        <tr className="font-label text-[10px] uppercase tracking-widest text-outline">
          <th scope="col" className={`text-left h-8 font-medium w-20 @3xl:w-24 ${PAD}`}>
            Ticker
          </th>
          <th scope="col" className={`text-left font-medium ${PAD}`}>
            Company
          </th>
          <th scope="col" className={`text-left font-medium w-24 ${PAD} ${WIDE_ONLY}`}>
            Exchange
          </th>
          <th scope="col" className={`text-left font-medium w-[34%] ${PAD} ${WIDE_ONLY}`}>
            Industry
          </th>
          <th scope="col" className={`text-left font-medium w-[17%] ${PAD} ${WIDE_ONLY}`}>
            Headquarters
          </th>
        </tr>
      </thead>
      <tbody>
        {companies.slice(0, rows).map((company) => {
          const [ticker, name, exchange, industry, headquarters, others] = company;
          const shown = tickerFor(company, filter);
          const path = `/app/research/companies/${shown}`;
          const alsoFound = typed ? [ticker, ...others].filter((t) => t !== shown && t.startsWith(typed)) : [];
          return (
            <tr
              key={ticker}
              // The whole row opens the company; the link inside it handles its own clicks.
              onClick={(e) => {
                if ((e.target as Element).closest('a')) return;
                navigate(path);
                onOpened();
              }}
              className="h-11 @3xl:h-9 cursor-pointer border-t border-outline-variant/15 hover:bg-surface-container-highest transition-colors font-label text-xs text-on-surface-variant"
            >
              <th scope="row" className={`text-left text-[13px] font-bold text-on-surface ${PAD}`}>
                <Link to={path} onClick={onOpened} className="hover:underline">
                  {shown}
                </Link>
              </th>
              <td className={`truncate text-on-surface ${PAD}`}>
                <span title={name}>{name}</span>
                {alsoFound.length > 0 && (
                  <span className="ml-2 text-[10px] text-outline">also {alsoFound.join(', ')}</span>
                )}
                <span className="block @3xl:hidden truncate text-[10px] text-outline">
                  {industry ? `${exchange} · ${industry}` : exchange}
                </span>
              </td>
              <td className={`${PAD} ${WIDE_ONLY}`}>{exchange}</td>
              <td className={`truncate ${PAD} ${WIDE_ONLY}`}>
                <Detail value={industry} />
              </td>
              <td className={`truncate ${PAD} ${WIDE_ONLY}`}>
                <Detail value={headquarters} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Every US-listed company with its basic SEC details and no prices; a row opens the company's page. */
export default function CompanyList({
  ownerId,
  size,
  onOpened,
}: {
  ownerId: string | null;
  size: ListSize;
  /** Called when a row opens its page, since the row that held focus is about to go. */
  onOpened: () => void;
}) {
  const { data, isError, error, refetch } = useCompanies();
  const [filter, changeFilter] = useListFilter('companies', ownerId);
  const found = useMemo(() => matching(data?.companies ?? [], filter), [data, filter]);
  const total = data?.companies.length ?? 0;

  let body: ReactNode;
  if (error instanceof ApiError && error.status === 404) {
    // A database whose list has never been loaded: nothing failed, and trying again cannot help.
    body = <p className="grow min-h-0 p-6 text-sm text-on-surface-variant">The company list is not available yet.</p>;
  } else if (isError) {
    body = (
      <div role="alert" className="grow min-h-0 overflow-y-auto p-6 text-sm text-error">
        <p>The company list could not be loaded.</p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="mt-3 px-4 py-2 bg-surface-container hover:bg-surface-container-highest text-on-surface text-xs font-bold font-label uppercase tracking-widest border border-outline-variant transition-colors"
        >
          Try again
        </button>
      </div>
    );
  } else if (!data) {
    body = (
      <div className="grow min-h-0 overflow-hidden p-3 flex flex-col gap-2 animate-pulse">
        <span className="sr-only">Loading the company list…</span>
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-8 bg-surface-container-high" />
        ))}
      </div>
    );
  } else if (found.length === 0) {
    body = (
      <p className="grow min-h-0 overflow-y-auto p-6 text-sm text-on-surface-variant">
        No company matches. You can still type any US ticker in the search box above.
      </p>
    );
  } else {
    body = (
      <ScrollRows list="companies" ownerId={ownerId} view={filter} total={found.length}>
        {(rows) => <CompanyTable companies={found} rows={rows} filter={filter} onOpened={onOpened} />}
      </ScrollRows>
    );
  }

  return (
    <ListBox
      list="companies"
      size={size}
      title="US-listed companies"
      heading="h2"
      count={
        data &&
        `${filter.trim() ? `${found.length.toLocaleString('en-US')} of ` : ''}${total.toLocaleString('en-US')} companies`
      }
      countClassName="max-sm:hidden"
      filter={{ label: 'Filter companies', placeholder: 'Filter by ticker, name or industry', value: filter, onChange: changeFilter }}
    >
      {body}
      {data && (
        <p className="shrink-0 px-3 py-1.5 border-t border-outline-variant/40 text-[10px] font-label text-outline">
          Source: SEC · updated {formatUtcDate(data.updated)} · for reference only
        </p>
      )}
    </ListBox>
  );
}
