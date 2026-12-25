import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { listExperiments } from '../../api/experiments';
import Breadcrumb from '../../components/nav/Breadcrumb';
import { MicroLabel, StatusChip } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useUpdateSearch } from '../../lib/searchParams';
import { SURVIVORSHIP_LABEL, TEMPLATE_LABELS, type ExperimentSummary } from '../../types/experiments';
import { formatUtcDate } from '../research/dateFormatters';
import { ScrollRows } from '../research/ListBox';
import { useListFilter } from '../research/useListFilter';
import NewExperimentLink from './NewExperimentLink';

const SMALL_BUTTON =
  'inline-flex items-center px-2 sm:px-3 h-7 whitespace-nowrap font-label text-[11px] uppercase tracking-widest transition-colors';
const OUTLINED = `${SMALL_BUTTON} border border-outline bg-surface-container text-on-surface hover:border-primary`;
// By the table's own width, since the sidebar takes a share of the window.
const WIDE_ONLY = 'hidden @3xl:table-cell';
const WIDER_ONLY = 'hidden @5xl:table-cell';
const WIDEST_ONLY = 'hidden @6xl:table-cell';
const TH = 'px-3 h-8 font-medium';
const MAX_NAMED = 3;

const period = ({ start, end }: ExperimentSummary) =>
  `${formatUtcDate(start)} → ${end ? formatUtcDate(end) : 'latest'}`;
const named = ({ symbols }: ExperimentSummary) =>
  symbols.slice(0, MAX_NAMED).join(', ') + (symbols.length > MAX_NAMED ? ` +${symbols.length - MAX_NAMED}` : '');

/** Finds the text in the question, the template's name or a ticker's start. */
const matches = ({ question, template, symbols }: ExperimentSummary, text: string) =>
  question.toLowerCase().includes(text) ||
  TEMPLATE_LABELS[template].toLowerCase().includes(text) ||
  symbols.some((s) => s.toLowerCase().startsWith(text));

/** The Workbench: the user's experiments, to open, compare or add to. */
export default function WorkbenchPage() {
  const ownerId = useAuth().user?.id ?? null;
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['experiments', ownerId],
    queryFn: () => listExperiments(50),
  });
  const [filter, changeFilter] = useListFilter('experiments', ownerId);
  const text = filter.trim().toLowerCase();
  const found = data?.filter((item) => matches(item, text)) ?? [];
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
    <div data-home-fit className="w-full h-full px-6 flex flex-col gap-3">
      <Breadcrumb current="Workbench" action={<NewExperimentLink pick={state.pick} />} />
      <section
        aria-labelledby="experiments-title"
        className="flex-1 min-h-0 min-w-0 flex flex-col bg-surface-container-low border border-outline-variant"
      >
        <div className="shrink-0 flex flex-wrap items-center gap-x-3 min-h-9 px-3 sm:pr-1 border-b border-outline-variant/40">
          <h1
            id="experiments-title"
            className="font-headline text-[11px] font-bold uppercase tracking-widest leading-9 text-primary whitespace-nowrap"
          >
            Your experiments
          </h1>
          <p role="status" className="font-label text-[10px] text-outline">
            {data && data.length > 0 && `${text ? `${found.length} of ` : ''}${data.length}`}
          </p>
          <div className="ml-auto flex items-center gap-1 h-9">
            {picked.length > 0 && (
              <button
                type="button"
                aria-label="Clear picks"
                onClick={() => updateSearch((p) => p.delete('pick'))}
                className={`${SMALL_BUTTON} text-outline hover:text-on-surface`}
              >
                Clear<span className="max-sm:hidden">&nbsp;picks</span>
              </button>
            )}
            {comparable ? (
              <Link to={`/app/workbench/compare?ids=${picked.join(',')}`} className={OUTLINED}>
                Compare {picked.length}
              </Link>
            ) : (
              (data?.length ?? 0) > 1 && <MicroLabel className="px-2">Pick 2 to 4 to compare</MicroLabel>
            )}
          </div>
          {data && data.length > 0 && (
            <input
              type="search"
              aria-label="Filter your experiments"
              placeholder="Filter by question, template or symbol"
              value={filter}
              onChange={(e) => changeFilter(e.target.value)}
              className="w-full max-sm:mb-1 sm:w-72 h-7 px-2 bg-surface-container border border-outline-variant focus:border-primary focus:outline-none font-label text-xs text-on-surface placeholder:text-outline transition-colors"
            />
          )}
        </div>

        {found.length > 0 ? (
          <ScrollRows list="experiments" ownerId={ownerId} view={filter} total={found.length}>
            {(rows) => (
              <table className="w-full table-fixed border-collapse">
                <thead className="sticky top-0 z-10 bg-surface-container-low">
                  <tr className="font-label text-[10px] uppercase tracking-widest text-outline">
                    <th scope="col" className="w-10">
                      <span className="sr-only">Pick</span>
                    </th>
                    <th scope="col" className={`${TH} pl-0 text-left`}>Question</th>
                    <th scope="col" className={`${TH} text-left w-40 ${WIDE_ONLY}`}>Template</th>
                    <th scope="col" className={`${TH} text-left w-44 ${WIDER_ONLY}`}>Symbols</th>
                    <th scope="col" className={`${TH} text-right w-56 ${WIDE_ONLY}`}>Period</th>
                    <th scope="col" className={`${TH} text-right w-32 ${WIDEST_ONLY}`}>Created</th>
                    <th scope="col" className={`${TH} max-@3xl:px-2 text-right w-32 @3xl:w-40`}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {found.slice(0, rows).map((item) => (
                    <tr
                      key={item.id}
                      // The whole row opens the result; the link and the pick handle their own clicks.
                      onClick={(e) => {
                        if (!(e.target as Element).closest('a, label')) navigate(`/app/workbench/${item.id}`, { state });
                      }}
                      className={`h-10 cursor-pointer border-t border-outline-variant/15 hover:bg-surface-container-highest transition-colors font-label text-xs text-on-surface-variant ${
                        picked.includes(item.id) ? 'bg-surface-container-high' : ''
                      }`}
                    >
                      <td className="h-px">
                        <label className="flex items-center justify-center h-full min-h-10 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={picked.includes(item.id)}
                            onChange={() => toggle(item.id)}
                            aria-label={`Pick for comparison: ${item.question}`}
                            className="accent-primary"
                          />
                        </label>
                      </td>
                      <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                        <Link
                          to={`/app/workbench/${item.id}`}
                          state={state}
                          title={item.question}
                          className="line-clamp-2 break-words font-body text-sm text-on-surface hover:underline"
                        >
                          {item.question}
                        </Link>
                        <span className="block @3xl:hidden text-[10px] text-outline">
                          {TEMPLATE_LABELS[item.template]} · {named(item)}
                          <span className="block">{period(item)}</span>
                        </span>
                        {item.replay_of && <span className="block text-[10px] text-outline">Replay</span>}
                      </th>
                      <td className={`px-3 ${WIDE_ONLY}`}>
                        {TEMPLATE_LABELS[item.template]}
                        {/* Until the symbols have a column of their own. */}
                        <span title={item.symbols.join(', ')} className="block @5xl:hidden truncate text-[10px] text-outline">
                          {named(item)}
                        </span>
                      </td>
                      <td className={`px-3 truncate ${WIDER_ONLY}`} title={item.symbols.join(', ')}>
                        {named(item)}
                      </td>
                      <td className={`px-3 text-right tabular-nums whitespace-nowrap ${WIDE_ONLY}`}>{period(item)}</td>
                      <td className={`px-3 text-right tabular-nums whitespace-nowrap ${WIDEST_ONLY}`}>
                        {formatUtcDate(item.created_at)}
                      </td>
                      <td className="px-2 @3xl:px-3 text-right">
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
          </ScrollRows>
        ) : (
          <div className="grow min-h-0 overflow-y-auto p-6 font-body text-sm text-on-surface-variant">
            {isLoading && <p>Loading your experiments…</p>}
            {isError && !data && (
              <div role="alert" className="text-error">
                <p>Your experiments could not be loaded.</p>
                <button type="button" onClick={() => void refetch()} className={`mt-3 ${OUTLINED}`}>
                  Try again
                </button>
              </div>
            )}
            {data?.length === 0 && (
              <p>
                No experiments yet. An experiment simulates a fixed template on daily history to study how it behaved.
              </p>
            )}
            {data && data.length > 0 && <p>None of your experiments matches.</p>}
          </div>
        )}
        <p className="shrink-0 px-3 py-1.5 border-t border-outline-variant/40 font-label text-[10px] text-outline">
          {SURVIVORSHIP_LABEL}
        </p>
      </section>
    </div>
  );
}
