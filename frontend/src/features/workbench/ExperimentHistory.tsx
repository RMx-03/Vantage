import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { useUpdateSearch } from '../../lib/searchParams';
import { listExperiments } from '../../api/experiments';
import { MicroLabel, Panel, PanelHeader, StatusChip } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { TEMPLATE_LABELS } from '../../types/experiments';

export default function ExperimentHistory() {
  const ownerId = useAuth().user?.id ?? null;
  const { data, isLoading, isError } = useQuery({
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

  return (
    <Panel className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PanelHeader icon="history">Your experiments</PanelHeader>
        {picked.length > 0 && (
          <button
            type="button"
            onClick={() => updateSearch((p) => p.delete('pick'))}
            className="ml-auto text-xs font-label uppercase tracking-widest text-outline hover:text-on-surface"
          >
            Clear picks
          </button>
        )}
        {comparable ? (
          <Link
            to={`/app/workbench/compare?ids=${picked.join(',')}`}
            className="text-xs font-bold font-label uppercase tracking-widest border border-outline-variant px-4 py-2 text-on-surface hover:bg-surface-container-highest"
          >
            Compare {picked.length}
          </Link>
        ) : (
          <MicroLabel>Pick 2 to 4 to compare</MicroLabel>
        )}
      </div>
      {isLoading && <MicroLabel>Loading…</MicroLabel>}
      {isError && <p className="text-sm text-error font-body">History could not be loaded.</p>}
      {data && data.length === 0 && (
        <p className="text-sm text-outline font-body">No experiments yet.</p>
      )}
      <ul className="flex flex-col gap-2">
        {data?.map((item) => (
          <li key={item.id} className="flex items-start gap-3">
            <input
              type="checkbox"
              checked={picked.includes(item.id)}
              onChange={() => toggle(item.id)}
              aria-label={`Pick for comparison: ${item.question}`}
              className="mt-4 accent-primary"
            />
            <Link
              to={`/app/workbench/${item.id}`}
              state={{ pick: params.get('pick') }}
              className="flex flex-1 flex-col gap-2 border border-outline-variant bg-surface-container-low p-3 hover:border-outline hover:bg-surface-container"
            >
              <span className="text-sm text-on-surface font-body">{item.question}</span>
              <span className="flex flex-wrap items-center gap-3">
                <StatusChip
                  status={item.research_status ?? (item.status === 'failed' ? 'failed' : 'unknown')}
                  label={item.research_status ?? item.status}
                />
                <MicroLabel>{TEMPLATE_LABELS[item.template]}</MicroLabel>
                <MicroLabel>{item.symbols.length} symbols</MicroLabel>
                <MicroLabel>
                  {item.start} → {item.end ?? 'latest'}
                </MicroLabel>
                {item.replay_of && <MicroLabel>replay</MicroLabel>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
