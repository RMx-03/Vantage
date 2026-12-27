import { useQuery } from '@tanstack/react-query';
import { getCompanyPart } from '../../../api/companies';
import { ApiError } from '../../../api/researchRuns';
import type { CompanyInsiders, CompanyParts } from '../../../types/company';

const HOUR = 3_600_000;

/** One source of the company page. Each is asked for by itself, so a failed one leaves the others alone. */
export function useCompanyPart<P extends keyof CompanyParts>(symbol: string, part: P) {
  return useQuery({
    queryKey: ['company', symbol, part],
    queryFn: () => getCompanyPart(symbol, part),
    // The server loads what it could not in time on the next visit.
    staleTime: ({ state }) => ((state.data as Partial<CompanyInsiders> | undefined)?.filings_not_loaded ? 0 : HOUR),
    gcTime: HOUR,
    // The server has already spent up to 12 s; a second wait is the reader's choice.
    retry: (failures, error) => failures < 1 && !(error instanceof ApiError),
  });
}
