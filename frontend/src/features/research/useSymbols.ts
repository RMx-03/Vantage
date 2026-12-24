import { useQuery } from '@tanstack/react-query';
import { listSymbols } from '../../api/researchRuns';

/** How often the symbols refresh while one of their runs is still running. */
const REFRESH_MS = 10_000;

/** The user's researched symbols. The key sits under the runs' own, so whatever refreshes those refreshes this. */
export function useSymbols(ownerId: string | null, { enabled, live = false }: { enabled: boolean; live?: boolean }) {
  return useQuery({
    queryKey: ['research-runs', ownerId, 'symbols'],
    queryFn: listSymbols,
    enabled: ownerId !== null && enabled,
    staleTime: 30_000,
    refetchInterval: (query) =>
      live && query.state.data?.some((s) => s.newest.workflow_status === 'running') ? REFRESH_MS : false,
  });
}
