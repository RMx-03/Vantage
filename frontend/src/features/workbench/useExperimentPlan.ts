import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { planExperiment } from '../../api/experiments';
import type { ExperimentSpec } from '../../types/experiments';
import { buildSpec, type ExperimentForm } from './specBuilder';

/** How long the form rests before its plan is asked for. */
const PAUSE_MS = 500;

/**
 * The size of the experiment the form describes, a moment after its last change. Planning fetches
 * no data and does not depend on the texts, so they are neither waited for nor sent.
 */
export function useExperimentPlan(ownerId: string | null, form: ExperimentForm) {
  const built = buildSpec({ ...form, question: 'Plan', hypothesis: '', notes: '' });
  const wanted = built.ok ? JSON.stringify(built.spec) : null;
  const [settled, setSettled] = useState(wanted);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(wanted), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [wanted]);

  const current = settled !== null && settled === wanted;
  const { data, error, isFetching } = useQuery({
    queryKey: ['experiment-plan', ownerId, settled],
    queryFn: () => planExperiment(JSON.parse(settled!) as ExperimentSpec),
    enabled: current,
    staleTime: 5 * 60_000,
    // The last numbers stay, dimmed, until the next ones replace them.
    placeholderData: keepPreviousData,
  });
  return {
    spec: built.ok ? built.spec : null,
    plan: built.ok ? data : undefined,
    error: current ? error : null,
    updating: built.ok && (!current || isFetching),
  };
}
