import { useId, type ComponentProps, type FormEvent } from 'react';
import SymbolSearch from '../SymbolSearch';

/** The research page's search bar, with or without a run open. */
export default function WorkspaceBar({
  onSubmit,
  submitting,
  onViewHistory,
  ...search
}: Omit<ComponentProps<typeof SymbolSearch>, 'id'> & {
  onSubmit: (e: FormEvent) => void;
  submitting: boolean;
  onViewHistory: () => void;
}) {
  const inputId = useId();
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-x-3 gap-y-2 shrink-0">
      <label htmlFor={inputId} className="max-sm:sr-only text-[10px] font-label text-outline uppercase tracking-widest">
        Ticker or company
      </label>
      <SymbolSearch id={inputId} {...search} />
      <button
        type="submit"
        disabled={!search.valid || submitting}
        className="bg-primary text-on-primary font-bold px-5 h-9 hover:opacity-90 transition-opacity uppercase tracking-widest text-[11px] disabled:opacity-50 disabled:cursor-not-allowed"
      >
        Run research
      </button>
      <button
        type="button"
        onClick={onViewHistory}
        className="lg:ml-auto px-3 h-9 text-[11px] font-label uppercase tracking-widest border border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-on-surface hover:border-outline transition-colors"
      >
        View History
      </button>
    </form>
  );
}
