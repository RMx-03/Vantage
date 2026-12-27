import type { ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { ApiError } from '../../../api/researchRuns';
import ReportPanel from '../report/ReportPanel';

const BUTTON =
  'px-3 h-8 border border-outline-variant bg-surface-container-low font-label text-[11px] uppercase tracking-widest text-on-surface-variant hover:text-on-surface hover:border-outline disabled:opacity-50 transition-colors';

export const Note = ({ children }: { children: ReactNode }) => (
  <p className="p-3 text-sm text-on-surface-variant">{children}</p>
);

/** A panel's last line: its source and date. */
export const Foot = ({ children }: { children: ReactNode }) => (
  <p className="mt-auto shrink-0 border-t border-outline-variant/30 px-3 py-1.5 font-label text-[10px] text-outline">
    {children}
  </p>
);

/** One panel of the company page, with its own loading, missing and failed states. */
export default function CompanyPanel<T>({
  title,
  icon,
  what,
  query,
  aux,
  className = '',
  children,
}: {
  title: string;
  icon: string;
  /** What the panel holds, as its messages name it. */
  what: string;
  query: UseQueryResult<T>;
  aux?: (data: T) => ReactNode;
  className?: string;
  children: (data: T) => ReactNode;
}) {
  const { data, error, isPending, isFetching, refetch } = query;
  const status = error instanceof ApiError ? error.status : null;
  let body: ReactNode;
  if (data) body = children(data);
  else if (isPending) {
    body = (
      <div role="status" className="p-3 flex flex-col gap-2 animate-pulse">
        <span className="sr-only">Loading {what}…</span>
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-8 bg-surface-container-high" />
        ))}
      </div>
    );
  } else if (status === 404) body = <Note>No {what} found for this symbol.</Note>;
  else if (status === 403) body = <Note>Confirm your email address to see {what}.</Note>;
  else {
    body = (
      <div role="alert" className="p-3 text-sm text-error">
        <p>The {what} could not be loaded.</p>
        <button type="button" disabled={isFetching} onClick={() => void refetch()} className={`mt-3 ${BUTTON}`}>
          Try again
        </button>
      </div>
    );
  }
  return (
    <ReportPanel title={title} icon={icon} aux={data && aux?.(data)} className={className} bodyClassName="flex flex-col min-h-0">
      {body}
    </ReportPanel>
  );
}
