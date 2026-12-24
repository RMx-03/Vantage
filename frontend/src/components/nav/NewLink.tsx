import { Link } from 'react-router-dom';

/** Starts something new in this section: at the right end of the path row on each of its pages. */
export default function NewLink({ label, to, state }: { label: string; to: string; state?: object }) {
  const [verb, ...what] = label.split(' ');
  return (
    <Link
      to={to}
      state={state}
      aria-label={label}
      className="flex items-center gap-1 h-full pl-1.5 pr-2.5 border border-outline bg-surface-container-high font-label text-[11px] font-bold uppercase tracking-widest text-on-surface hover:border-primary transition-colors"
    >
      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
        add
      </span>
      {/* A phone has room for the first word only. */}
      <span>
        {verb}
        <span className="max-sm:hidden"> {what.join(' ')}</span>
      </span>
    </Link>
  );
}
