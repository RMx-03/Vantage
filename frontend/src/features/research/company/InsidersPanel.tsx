import { Fragment } from 'react';
import type { InsiderLine } from '../../../types/company';
import { formatUtcDate } from '../dateFormatters';
import { safeHref } from '../report/evidence';
import { Cell } from '../SymbolTable';
import CompanyPanel, { Foot, Note } from './CompanyPanel';
import { count, money, perShare, readFrom } from './companyFormat';
import { useCompanyPart } from './useCompanyPart';

/** Form 4 transaction codes in plain words. */
const CODES: Record<string, string> = {
  A: 'Grant or award',
  C: 'Option or unit converted',
  D: 'Returned to the company',
  F: 'Shares withheld for tax',
  G: 'Gift',
  J: 'Other, explained in the filing',
  M: 'Option or unit converted',
  P: 'Market transaction',
  S: 'Market transaction',
  W: 'Inheritance',
  X: 'Option exercised',
};
const DIRECTIONS = { acquired: '+ Acquired', disposed: '− Disposed' };

/** The SEC keeps many names in capitals: "HOOD AMY E" reads "Hood Amy E". */
const readable = (name: string) =>
  name === name.toUpperCase()
    ? name.replace(/[A-Z]+/g, (w) => (/^(II|III|IV|LLC|LP)$/.test(w) ? w : w[0] + w.slice(1).toLowerCase()))
    : name;

const plural = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;

// By the table's own width, since the sidebar takes a share of the window.
const WIDE_ONLY = 'hidden @3xl:table-cell';
const PAD = 'px-1.5 @3xl:px-3 first:pl-3 last:pr-3';

function Row({ line }: { line: InsiderLine }) {
  const { person, other_people: others, role, code, direction, shares, average_price, value } = line;
  const what = code ? (CODES[code] ?? `Code ${code}`) : 'Not stated';
  const tags = [line.planned && 'Planned ahead', line.form.endsWith('/A') && 'Amended'].filter(Boolean).map((tag) => (
    <Fragment key={String(tag)}>
      {' '}
      <span className="inline-block border border-outline-variant px-1.5 text-[10px] whitespace-nowrap text-on-surface-variant">{tag}</span>
    </Fragment>
  ));
  return (
    <tr className="h-11 border-t border-outline-variant/20 text-on-surface-variant">
      <td className={`${PAD} max-sm:text-[11px] whitespace-nowrap align-top @3xl:align-middle py-2`}>
        <a
          href={safeHref(line.url) ?? undefined}
          target="_blank"
          rel="noopener noreferrer"
          title="Open the filing on the SEC website"
          className="underline decoration-outline-variant hover:text-on-surface"
        >
          {formatUtcDate(line.traded ?? line.filed)}
        </a>
      </td>
      <th scope="row" className={`${PAD} py-2 text-left font-normal`}>
        <span className="font-bold text-on-surface">{person ? readable(person) : 'Name not stated'}</span>
        {others > 0 && ` and ${plural(others, 'other', 'others')}`}
        {role && <span className="block text-[11px] text-outline">{role}</span>}
        <span className="block @3xl:hidden text-[11px]">
          {what}
          {direction && ` · ${direction}`}
          {tags}
        </span>
      </th>
      <td className={`${PAD} ${WIDE_ONLY}`}>
        {what}
        {tags}
      </td>
      <td className={`${PAD} whitespace-nowrap ${WIDE_ONLY}`}>
        <Cell missing={!direction}>{direction && DIRECTIONS[direction]}</Cell>
      </td>
      <td className={`${PAD} py-2 text-right align-top @3xl:align-middle`}>
        <Cell missing={shares === null}>{shares !== null && count(shares)}</Cell>
      </td>
      <td className={`${PAD} text-right ${WIDE_ONLY}`}>
        <Cell missing={average_price === null}>{average_price !== null && perShare(average_price)}</Cell>
      </td>
      <td className={`${PAD} py-2 text-right align-top @3xl:align-middle`}>
        <Cell missing={value === null}>{value !== null && money(value)}</Cell>
      </td>
    </tr>
  );
}

/** What directors, officers and large holders reported about their own shares in the last 90 days. */
export default function InsidersPanel({ symbol, className }: { symbol: string; className?: string }) {
  const query = useCompanyPart(symbol, 'insiders');
  return (
    <CompanyPanel
      title="Insider filings"
      icon="badge"
      what="insider filings"
      query={query}
      className={className}
      aux={({ filings_total }) => `${plural(filings_total, 'Form 4 filing', 'Form 4 filings')} in 90 days`}
    >
      {(data) => {
        const { lines, filings_total: total, filings_without_share_lines: none, filings_not_loaded: waiting } = data;
        return (
          <>
            {lines.length > 0 ? (
              <div role="group" aria-label="Insider filings" tabIndex={0} className="@container overflow-auto max-h-96">
                <table className="w-full border-collapse font-label text-[13px] tabular-nums">
                  <thead className="sticky top-0 bg-surface-container-low">
                    <tr className="h-8 text-left text-[10px] uppercase tracking-widest text-outline">
                      <th scope="col" className={`${PAD} font-medium`}>Date</th>
                      <th scope="col" className={`${PAD} font-medium`}>Person</th>
                      <th scope="col" className={`${PAD} font-medium ${WIDE_ONLY}`}>What happened</th>
                      <th scope="col" className={`${PAD} font-medium ${WIDE_ONLY}`}>Shares</th>
                      <th scope="col" className={`${PAD} text-right font-medium`}>Number</th>
                      <th scope="col" className={`${PAD} text-right font-medium ${WIDE_ONLY}`}>Avg price</th>
                      <th scope="col" className={`${PAD} text-right font-medium`}>Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((line, i) => (
                      <Row key={i} line={line} />
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Note>
                {total === 0
                  ? `No insider filings since ${formatUtcDate(data.since)}.`
                  : waiting === total
                    ? 'The insider filings could not be loaded in time.'
                    : 'None of the filings read so far lists shares changing hands.'}
              </Note>
            )}
            {waiting > 0 && (
              <p className="flex flex-wrap items-center gap-3 border-t border-outline-variant/30 px-3 py-2 font-label text-xs text-on-surface-variant">
                {plural(waiting, 'filing', 'filings')} not loaded yet
                <button
                  type="button"
                  disabled={query.isFetching}
                  onClick={() => void query.refetch()}
                  className="px-2 h-6 border border-outline-variant text-[10px] uppercase tracking-widest hover:border-outline hover:text-on-surface disabled:opacity-50 transition-colors"
                >
                  {query.isFetching ? 'Loading…' : 'Load more'}
                </button>
              </p>
            )}
            <Foot>
              {readFrom(data)} · grants, gifts and tax withholding are routine
              {none > 0 && ` · ${plural(none, 'filing lists', 'filings list')} only options or similar awards, or no change`}
            </Foot>
          </>
        );
      }}
    </CompanyPanel>
  );
}
