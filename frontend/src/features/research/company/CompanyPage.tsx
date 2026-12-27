import { Link } from 'react-router-dom';
import type { ResearchSymbol } from '../../../types/research';
import { useCompanies } from '../companies';
import { formatRunDay } from '../dateFormatters';
import FilingsPanel from './FilingsPanel';
import { FinancialsPanel, LatestQuarterPanel } from './FinancialsPanels';
import InsidersPanel from './InsidersPanel';
import PricePanel from './PricePanel';

function LastRun({ symbol, run }: { symbol: string; run: ResearchSymbol | null }) {
  if (!run) return <p className="text-outline">You have not researched {symbol} yet</p>;
  const { newest, completed } = run;
  const status = completed?.run_id === newest.run_id ? completed.research_status : newest.workflow_status;
  return (
    <p className="text-on-surface-variant xl:text-right">
      Your last run
      <Link to={`/app/research/${newest.run_id}`} className="block text-on-surface underline decoration-outline-variant hover:decoration-primary">
        {[formatRunDay(newest.created_at), status?.replace(/_/g, ' ')].filter(Boolean).join(' · ')}
      </Link>
    </p>
  );
}

/** One company, read live from its sources: nothing here is saved, and no research run is needed. */
export default function CompanyPage({
  symbol,
  lastRun,
  onRun,
  starting,
}: {
  symbol: string;
  /** The user's runs of this symbol; null when there are none, undefined while that is not known. */
  lastRun: ResearchSymbol | null | undefined;
  onRun: () => void;
  starting: boolean;
}) {
  // A fund, or a company too new for the stored list, still has a page.
  const company = useCompanies().data?.companies.find(([ticker, , , , , others]) => ticker === symbol || others.includes(symbol));
  const name = company?.[1] ?? symbol;
  return (
    <>
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 bg-surface-container-low border border-outline-variant">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-baseline gap-x-3 text-on-surface">
            <span className="font-label text-2xl font-bold tracking-tight">{symbol}</span>{' '}
            {company && <span className="text-base">{name}</span>}
          </h1>
          {company && (
            <p className="mt-1 font-label text-xs text-on-surface-variant">{company.slice(2, 5).filter(Boolean).join(' · ')}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 font-label text-xs max-sm:w-full sm:ml-auto">
          {lastRun !== undefined && <LastRun symbol={symbol} run={lastRun} />}
          <button
            type="button"
            onClick={onRun}
            disabled={starting}
            className="bg-primary text-on-primary font-bold px-5 h-9 max-sm:w-full hover:opacity-90 transition-opacity uppercase tracking-widest text-[11px] disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Run research
          </button>
        </div>
      </header>
      {/* Price beside the quarter and the filings; the filings fill what the financials leave them. */}
      <div className="grid gap-3 grid-cols-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] xl:grid-rows-[auto_1fr_auto]">
        <PricePanel symbol={symbol} className="xl:row-span-2" />
        <LatestQuarterPanel symbol={symbol} name={name} />
        <FinancialsPanel symbol={symbol} name={name} className="xl:col-start-1 xl:row-start-3" />
        <FilingsPanel symbol={symbol} className="xl:col-start-2 xl:row-start-2 xl:row-span-2" />
      </div>
      <InsidersPanel symbol={symbol} />
    </>
  );
}
