import { Link } from 'react-router-dom';

/** Where the user is, at the same place on every page. The steps before it are the way back. */
export default function Breadcrumb({
  path = [],
  current,
}: {
  path?: { label: string; to: string; onClick?: () => void }[];
  current: string;
}) {
  return (
    <nav aria-label="Breadcrumb" className="shrink-0">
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
  );
}
