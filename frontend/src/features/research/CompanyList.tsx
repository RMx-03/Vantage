import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listCompanies, type Company } from '../../api/companies';
import { ApiError } from '../../api/researchRuns';
import { COMPANY_FILTER, keepCompanyListPlace, readCompanyListPlace } from '../../lib/tabState';
import { readSession, writeSession } from '../../lib/sessionState';
import { formatUtcDate } from './dateFormatters';

/** Rows drawn at first, and added each time the end comes near: thousands at once are slow. */
const PAGE = 100;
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
    const tickers = [ticker, ...others].map((t) => t.toLowerCase());
    if (tickers.includes(text)) groups[0].push(company);
    else if (tickers.some((t) => t.startsWith(text))) groups[1].push(company);
    else if (name.toLowerCase().includes(text) || industry?.toLowerCase().includes(text)) groups[2].push(company);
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

/** Keyed on the filter, so that a new filter starts at its first rows; `place` is where to start instead. */
function Companies({
  companies,
  filter,
  place,
  onPlace,
  onPick,
}: {
  companies: readonly Company[];
  filter: string;
  place: { top: number; rows: number } | null;
  onPlace: (top: number, rows: number) => void;
  onPick: (ticker: string) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState(place?.rows ?? PAGE);
  const typed = filter.trim().toUpperCase();
  useLayoutEffect(() => {
    if (place && scroller.current) scroller.current.scrollTop = place.top;
  }, [place]);

  return (
    <div
      ref={scroller}
      onScroll={({ currentTarget: el }) => {
        const nearEnd = el.scrollTop + el.clientHeight > el.scrollHeight - 1000;
        const next = nearEnd && rows < companies.length ? rows + PAGE : rows;
        onPlace(el.scrollTop, next);
        setRows(next);
      }}
      className="@container flex-1 min-h-0 overflow-y-auto"
    >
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
          {companies.slice(0, rows).map(([ticker, name, exchange, industry, headquarters, others]) => {
            // A share class typed in full is the one the user means.
            const shown = others.includes(typed) ? typed : ticker;
            const alsoFound = typed ? [ticker, ...others].filter((t) => t !== shown && t.startsWith(typed)) : [];
            return (
              <tr
                key={ticker}
                // The whole row fills the search box; the button is its keyboard way in.
                onClick={() => onPick(shown)}
                className="h-11 @3xl:h-9 cursor-pointer border-t border-outline-variant/15 hover:bg-surface-container-highest transition-colors font-label text-xs text-on-surface-variant"
              >
                <th scope="row" className={`text-left text-[13px] font-bold text-on-surface ${PAD}`}>
                  <button type="button" title={`Put ${shown} in the search box`} className="hover:underline">
                    {shown}
                  </button>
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
    </div>
  );
}

/** Every US-listed company with its basic SEC details and no prices, to pick a symbol from. */
export default function CompanyList({
  ownerId,
  onPick,
}: {
  ownerId: string | null;
  onPick: (ticker: string) => void;
}) {
  const { data, isError, error, refetch } = useQuery({
    queryKey: ['companies'],
    queryFn: listCompanies,
    staleTime: Infinity,
  });
  // Kept here and only remembered in the session, so it works where storage is refused.
  const [filter, setFilter] = useState(() => readSession<string>(COMPANY_FILTER, ownerId) ?? '');
  const [place, setPlace] = useState(() => {
    const left = readCompanyListPlace();
    return left?.ownerId === ownerId && left.filter === filter ? left : null;
  });
  const found = useMemo(() => matching(data?.companies ?? [], filter), [data, filter]);
  const total = data?.companies.length ?? 0;

  let body: ReactNode;
  if (error instanceof ApiError && error.status === 404) {
    // A database whose list has never been loaded: nothing failed, and trying again cannot help.
    body = <p className="flex-1 min-h-0 p-6 text-sm text-on-surface-variant">The company list is not available yet.</p>;
  } else if (isError) {
    body = (
      <div role="alert" className="flex-1 min-h-0 overflow-y-auto p-6 text-sm text-error">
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
      <div className="flex-1 min-h-0 overflow-hidden p-3 flex flex-col gap-2 animate-pulse">
        <span className="sr-only">Loading the company list…</span>
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-8 bg-surface-container-high" />
        ))}
      </div>
    );
  } else if (found.length === 0) {
    body = (
      <p className="flex-1 min-h-0 overflow-y-auto p-6 text-sm text-on-surface-variant">
        No company matches. You can still type any US ticker in the search box above.
      </p>
    );
  } else {
    body = (
      <Companies
        key={filter}
        companies={found}
        filter={filter}
        place={place}
        onPlace={(top, rows) => keepCompanyListPlace({ ownerId, filter, top, rows })}
        onPick={onPick}
      />
    );
  }

  return (
    <section
      aria-labelledby="company-list-title"
      className="flex-1 min-h-60 min-w-0 flex flex-col bg-surface-container-low border border-outline-variant"
    >
      <div className="flex items-center gap-3 px-3 h-11 shrink-0 border-b border-outline-variant/40">
        <h2
          id="company-list-title"
          className="font-headline text-[11px] font-bold uppercase tracking-widest text-primary whitespace-nowrap"
        >
          US-listed companies
        </h2>
        <p role="status" className="hidden sm:block text-[10px] font-label text-outline whitespace-nowrap">
          {data &&
            `${filter.trim() ? `${found.length.toLocaleString('en-US')} of ` : ''}${total.toLocaleString('en-US')} companies`}
        </p>
        <input
          type="search"
          aria-label="Filter companies"
          placeholder="Filter by ticker, name or industry"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setPlace(null);
            keepCompanyListPlace(null);
            writeSession(COMPANY_FILTER, ownerId, e.target.value || undefined);
          }}
          className="ml-auto w-72 min-w-0 h-7 px-2 bg-surface-container border border-outline-variant focus:border-primary focus:outline-none font-label text-xs text-on-surface placeholder:text-outline transition-colors"
        />
      </div>
      {body}
      {data && (
        <p className="shrink-0 px-3 py-1.5 border-t border-outline-variant/40 text-[10px] font-label text-outline">
          Source: SEC · updated {formatUtcDate(data.updated)} · for reference only
        </p>
      )}
    </section>
  );
}
