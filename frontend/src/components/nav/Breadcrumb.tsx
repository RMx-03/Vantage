import type { ReactNode } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { historyIndex } from '../../lib/historyIndex';

/**
 * Where the user is, at the same place on every page. Below a top page it starts with Back, which
 * returns to the page they came from; the steps of the path go up from here. `action` ends the row.
 */
export default function Breadcrumb({
  path = [],
  current,
  action,
}: {
  path?: { label: string; to: string; onClick?: () => void }[];
  current: ReactNode;
  action?: ReactNode;
}) {
  const navigate = useNavigate();
  // From Terminal: the history entry the app was opened on, in this tab and since the last reload.
  const enteredAt = useOutletContext<number | null>();
  const parent = path.at(-1);
  // The entry before the first one may be the landing page or another site: go up a page instead.
  const goBack = () => {
    parent?.onClick?.();
    if (enteredAt != null && historyIndex() > enteredAt) navigate(-1);
    else if (parent) navigate(parent.to);
  };
  return (
    <div className="flex items-center gap-3 h-7 shrink-0">
      {parent && (
        <button
          type="button"
          onClick={goBack}
          className="flex items-center gap-1 h-full px-1.5 sm:pr-2.5 shrink-0 border border-outline-variant bg-surface-container-low font-label text-[11px] uppercase tracking-widest text-on-surface-variant hover:text-on-surface hover:border-outline transition-colors"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
            arrow_back
          </span>
          <span className="max-sm:sr-only">Back</span>
        </button>
      )}
      <nav aria-label="Breadcrumb" className="min-w-0">
        <ol className="flex items-center gap-2 h-5 font-label text-xs">
          {path.map(({ label, to, onClick }) => (
            <li key={label} className="flex items-center gap-2 shrink-0 text-outline">
              <Link to={to} onClick={onClick} className="text-on-surface-variant hover:text-on-surface hover:underline">
                {label}
              </Link>
              <span aria-hidden="true">›</span>
            </li>
          ))}
          <li aria-current="page" className="truncate font-bold text-on-surface">
            {current}
          </li>
        </ol>
      </nav>
      {action && <div className="ml-auto h-full shrink-0">{action}</div>}
    </div>
  );
}
