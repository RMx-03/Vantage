import { useRef, type ReactNode } from 'react';

export interface Chip {
  text: string;
  /** Said on hover: the company behind a ticker. */
  title?: string;
  bad?: boolean;
}

/** Removable chips with a text box after them. `children` is that box, and what hangs under it. */
export default function ChipBox({
  chips,
  onRemove,
  invalid,
  children,
}: {
  chips: Chip[];
  onRemove: (index: number) => void;
  invalid: boolean;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const focusInput = () => box.current?.querySelector('input')?.focus();
  return (
    <div
      ref={box}
      onClick={(e) => {
        if (e.target === e.currentTarget) focusInput();
      }}
      className={`relative flex flex-wrap items-center gap-1.5 min-h-9 px-1.5 py-1 bg-surface-container border focus-within:border-primary transition-colors cursor-text ${
        invalid ? 'border-error' : 'border-outline-variant'
      }`}
    >
      {chips.map(({ text, title, bad }, i) => (
        <span
          key={`${text}-${i}`}
          title={title}
          className={`inline-flex items-center h-6.5 pl-2 max-w-full bg-surface-container-highest border font-label text-xs font-bold cursor-default ${
            bad ? 'border-error text-error' : 'border-outline-variant text-on-surface'
          }`}
        >
          <span className="truncate">{text}</span>
          <button
            type="button"
            aria-label={`Remove ${text}`}
            onClick={() => {
              onRemove(i);
              // The button goes with its chip; the box keeps the focus.
              focusInput();
            }}
            className="flex items-center justify-center w-6 h-full shrink-0 text-outline hover:text-on-surface"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[14px]">
              close
            </span>
          </button>
        </span>
      ))}
      {children}
    </div>
  );
}
