import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { listExperiments } from '../../api/experiments';
import Breadcrumb from '../../components/nav/Breadcrumb';
import { MicroLabel, StatusChip } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useUpdateSearch } from '../../lib/searchParams';
import { SURVIVORSHIP_LABEL, TEMPLATE_LABELS, type ExperimentSummary } from '../../types/experiments';
import { hasWorkbenchDraft } from './draft';

const BUTTON = 'inline-flex items-center px-4 h-9 font-label text-[11px] uppercase tracking-widest transition-colors';
const OUTLINED = `${BUTTON} border border-outline-variant bg-surface-container-low text-on-surface hover:border-outline`;
// By the table's own width, since the sidebar takes a share of the window.
const WIDE_ONLY = 'hidden @3xl:table-cell';
const TH = 'px-3 h-8 font-medium';

const period = ({ start, end }: ExperimentSummary) => `${start} → ${end ?? 'latest'}`;

/** The Workbench: the user's experiments, to open, compare or add to. */
export default function WorkbenchPage() {
  const ownerId = useAuth().user?.id ?? null;
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['experiments', ownerId],
    queryFn: () => listExperiments(50),
  });
  // Picks live in the url, so leaving for a result and coming back by Back keeps them.
  const [params] = useSearchParams();
  const picks = (p: URLSearchParams) => (p.get('pick') ?? '').split(',').filter(Boolean);
  const picked = picks(params).filter((id) => data?.some((item) => item.id === id));
  const updateSearch = useUpdateSearch();
  // From the live URL, so a second quick click builds on the first.
  const toggle = (id: string) =>
    updateSearch((p) => {
      const now = picks(p);
      const next = now.includes(id) ? now.filter((x) => x !== id) : [...now, id];
      if (next.length) p.set('pick', next.join(','));
      else p.delete('pick');
    });
  const comparable = picked.length >= 2 && picked.length <= 4;
  // The pages opened from here lead back with the same picks.
  const state = { pick: params.get('pick') };

  return (
    <div className="w-full px-6 flex flex-col gap-4">
      <Breadcrumb current="Workbench" />
      <header className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h1 className="font-headline text-lg font-bold text-primary">Your experiments</h1>
          <p className="text-xs font-label text-outline">{SURVIVORSHIP_LABEL}</p>
        </div>
        {picked.length > 0 && (
          <button
            type="button"
            onClick={() => updateSearch((p) => p.delete('pick'))}
            className="text-[11px] font-label uppercase tracking-widest text-outline hover:text-on-surface"
          >
            Clear picks
          </button>
        )}
        {comparable ? (
          <Link to={`/app/workbench/compare?ids=${picked.join(',')}`} className={OUTLINED}>
            Compare {picked.length}
          </Link>
        ) : (
          (data?.length ?? 0) > 1 && <MicroLabel>Pick 2 to 4 to compare</MicroLabel>
        )}
        <Link
          to="/app/workbench/new"
          state={state}
          className={`${BUTTON} bg-primary text-on-primary font-bold hover:opacity-90`}
        >
          {hasWorkbenchDraft(ownerId) ? 'Continue draft' : 'New experiment'}
        </Link>
      </header>

      <div className="@container border border-outline-variant bg-surface-container-low">
        {isLoading && <p className="p-6 text-sm font-body text-outline">Loading your experiments…</p>}
        {isError && !data && (
          <div role="alert" className="p-6 text-sm font-body text-error">
            <p>Your experiments could not be loaded.</p>
            <button type="button" onClick={() => void refetch()} className={`mt-3 ${OUTLINED}`}>
              Try again
            </button>
          </div>
        )}
        {data?.length === 0 && (
          <p className="p-6 text-sm font-body text-on-surface-variant">
            No experiments yet. An experiment simulates a fixed template on daily history to study how it behaved.
          </p>
        )}
        {data && data.length > 0 && (
          <table className="w-full table-fixed border-collapse">
            <thead>
              <tr className="font-label text-[10px] uppercase tracking-widest text-outline">
                <th scope="col" className="w-10">
                  <span className="sr-only">Pick</span>
                </th>
                <th scope="col" className={`${TH} pl-0 text-left`}>Question</th>
                <th scope="col" className={`${TH} text-left w-[22%] ${WIDE_ONLY}`}>Template</th>
                <th scope="col" className={`${TH} text-right w-24 ${WIDE_ONLY}`}>Symbols</th>
                <th scope="col" className={`${TH} text-right w-52 ${WIDE_ONLY}`}>Period</th>
                <th scope="col" className={`${TH} text-right w-36 @3xl:w-40`}>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.map((item) => (
                <tr
                  key={item.id}
                  // The whole row opens the result; the link and the pick handle their own clicks.
                  onClick={(e) => {
                    if (!(e.target as Element).closest('a, label')) navigate(`/app/workbench/${item.id}`, { state });
                  }}
                  className="h-12 cursor-pointer border-t border-outline-variant/15 hover:bg-surface-container-highest transition-colors font-label text-xs text-on-surface-variant"
                >
                  <td>
                    <label className="flex items-center justify-center h-12 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={picked.includes(item.id)}
                        onChange={() => toggle(item.id)}
                        aria-label={`Pick for comparison: ${item.question}`}
                        className="accent-primary"
                      />
                    </label>
                  </td>
                  <th scope="row" className="py-2 pr-3 text-left font-normal">
                    <Link
                      to={`/app/workbench/${item.id}`}
                      state={state}
                      title={item.question}
                      className="line-clamp-2 break-words font-body text-sm text-on-surface hover:underline"
                    >
                      {item.question}
                    </Link>
                    <span className="block @3xl:hidden text-[10px] text-outline">
                      {TEMPLATE_LABELS[item.template]}
                      <span className="block whitespace-nowrap tracking-tighter">{period(item)}</span>
                    </span>
                    {item.replay_of && <span className="block text-[10px] text-outline">Replay</span>}
                  </th>
                  <td className={`px-3 ${WIDE_ONLY}`}>{TEMPLATE_LABELS[item.template]}</td>
                  <td className={`px-3 text-right tabular-nums ${WIDE_ONLY}`}>{item.symbols.length}</td>
                  <td className={`px-3 text-right tabular-nums whitespace-nowrap ${WIDE_ONLY}`}>{period(item)}</td>
                  <td className="px-3 text-right">
                    <StatusChip
                      status={item.research_status ?? (item.status === 'failed' ? 'failed' : 'unknown')}
                      label={item.research_status ? undefined : item.status}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
