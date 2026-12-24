import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import Breadcrumb from '../../components/nav/Breadcrumb';
import NewExperimentLink from './NewExperimentLink';

/** A page under the Workbench. The path back keeps the comparison picks the page was opened with. */
export default function WorkbenchShell({
  current,
  pick,
  children,
}: {
  current: string;
  /** The picks to go back with; those of the list this was opened from when left out. */
  pick?: string;
  children: ReactNode;
}) {
  const { pathname, state } = useLocation();
  const picks = pick ?? (state as { pick?: string | null } | null)?.pick;
  return (
    <div className="w-full px-6 flex flex-col gap-4">
      <Breadcrumb
        path={[{ label: 'Workbench', to: picks ? `/app/workbench?pick=${picks}` : '/app/workbench' }]}
        current={current}
        action={pathname !== '/app/workbench/new' && <NewExperimentLink pick={picks} />}
      />
      <div className="w-full max-w-5xl flex flex-col gap-6">{children}</div>
    </div>
  );
}
