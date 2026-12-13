import { useId, type ComponentProps } from 'react';
import { MicroLabel } from '../../../components/ui';
import type SymbolSearchForm from '../SymbolSearchForm';

/**
 * The compact search bar shown while a run is open. It takes the hero form's props, so
 * the workspace drives both with the same state and validation.
 */
export default function WorkspaceBar({
  value,
  onChange,
  onSubmit,
  recent,
  onPickRecent,
  submitting,
  valid,
  onViewHistory,
  onNewResearch,
  autoFocus,
}: ComponentProps<typeof SymbolSearchForm> & {
  onViewHistory: () => void;
  onNewResearch: () => void;
  autoFocus?: boolean;
}) {
  const inputId = useId();
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-x-3 gap-y-2 shrink-0">
      <label htmlFor={inputId} className="text-[10px] font-label text-outline uppercase tracking-widest">
        US equity symbol
      </label>
      <div className="bg-surface-container-low border border-outline-variant focus-within:border-primary transition-colors w-48">
        <input
          id={inputId}
          autoFocus={autoFocus}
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
      <span className="flex-1" />
      <button
        type="button"
        onClick={onNewResearch}
        className="lg:hidden px-3 h-9 text-[11px] font-label uppercase tracking-widest border border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-on-surface hover:border-outline transition-colors"
      >
        New research
      </button>
      <button
        type="button"
        onClick={onViewHistory}
        className="px-3 h-9 text-[11px] font-label uppercase tracking-widest border border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-on-surface hover:border-outline transition-colors"
      >
        View History
      </button>
    </form>
  );
}
