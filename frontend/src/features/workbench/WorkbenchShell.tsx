import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import Breadcrumb from '../../components/nav/Breadcrumb';
import NewExperimentLink from './NewExperimentLink';

/** A page under the Workbench. The path back keeps the comparison picks the page was opened with. */
export default function WorkbenchShell({
  current,
  pick,
  fit = false,
  children,
}: {
  current: string;
  /** The picks to go back with; those of the list this was opened from when left out. */
  pick?: string;
  /** Takes the window's height, and its panels scroll. */
  fit?: boolean;
  children: ReactNode;
}) {
  const { pathname, state } = useLocation();
  const picks = pick ?? (state as { pick?: string | null } | null)?.pick;
  return (
    <div data-home-fit={fit || undefined} className="w-full px-6 flex flex-col gap-3 data-home-fit:h-full">
      <Breadcrumb
        path={[{ label: 'Workbench', to: picks ? `/app/workbench?pick=${picks}` : '/app/workbench' }]}
        current={current}
        action={pathname !== '/app/workbench/new' && <NewExperimentLink pick={picks} />}
      />
      {children}
    </div>
  );
}
