import { useId, type ComponentProps } from 'react';
import { Link } from 'react-router-dom';
import { MicroLabel } from '../../../components/ui';
import type SymbolSearchForm from '../SymbolSearchForm';

/**
 * The research page's search bar, with or without a run open. It takes the legacy form's
 * props, so the workspace drives both with the same state and validation.
 */
export default function WorkspaceBar({
  value,
  onChange,
  onSubmit,
  recent,
  onPickRecent,
  submitting,
  valid,
  inputRef,
  onViewHistory,
  onSymbols,
}: ComponentProps<typeof SymbolSearchForm> & {
  onViewHistory: () => void;
  /** Set away from home: shows the way back to the symbols, and runs when it is taken. */
  onSymbols?: () => void;
}) {
  const inputId = useId();
  return (
    <form data-workspace-bar onSubmit={onSubmit} className="flex flex-wrap items-center gap-x-3 gap-y-2 shrink-0">
      <label htmlFor={inputId} className="text-[10px] font-label text-outline uppercase tracking-widest">
        US equity symbol
      </label>
      <div className="bg-surface-container-low border border-outline-variant focus-within:border-primary transition-colors w-48">
        <input
          id={inputId}
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="e.g. AAPL, MSFT"
          className="w-full bg-transparent border-none focus:outline-none focus:ring-0 text-on-surface font-label text-sm px-3 h-9 placeholder:text-outline-variant"
        />
      </div>
      <button
        type="submit"
        disabled={!valid || submitting}
        className="bg-primary text-on-primary font-bold px-5 h-9 hover:opacity-90 transition-opacity uppercase tracking-widest text-[11px] disabled:opacity-50 disabled:cursor-not-allowed"
      >
        Run research
      </button>
      {recent.length > 0 && (
        <>
          <MicroLabel>Recent:</MicroLabel>
          {recent.map((sym) => (
            <button
              key={sym}
              type="button"
              onClick={() => onPickRecent(sym)}
              className="font-label text-[10px] text-primary uppercase hover:text-on-surface transition-colors"
            >
              ${sym}
            </button>
          ))}
        </>
      )}
      <div className="lg:ml-auto flex items-center gap-3">
        {/* On the right, so the search box stays where it is when this appears. */}
        {onSymbols && (
          <Link
            to="/app/research"
            onClick={onSymbols}
            className="inline-flex items-center px-3 h-9 text-[11px] font-label uppercase tracking-widest border border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-on-surface hover:border-outline transition-colors"
          >
            <span aria-hidden="true">←&nbsp;</span>Symbols
          </Link>
        )}
        <button
          type="button"
          onClick={onViewHistory}
          className="px-3 h-9 text-[11px] font-label uppercase tracking-widest border border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-on-surface hover:border-outline transition-colors"
        >
          View History
        </button>
      </div>
    </form>
  );
}
