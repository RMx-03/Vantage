import { useId, type ReactNode } from 'react';

/** The report's panel frame: a title row and a body that scrolls inside the panel in fit mode. */
export default function ReportPanel({
  title,
  icon,
  aux,
  fit = false,
  className = '',
  bodyClassName = 'p-3',
  children,
}: {
  title: string;
  icon?: string;
  aux?: ReactNode;
  fit?: boolean;
  className?: string;
  /** Padding of the body; a table with a sticky header needs none, so it sticks flush. */
  bodyClassName?: string;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className={`bg-surface-container-low border border-outline-variant flex flex-col min-w-0 ${fit ? 'min-h-0' : ''} ${className}`}
    >
      <div className="flex items-center justify-between gap-2 px-3 h-9 border-b border-outline-variant/40 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {icon && (
            <span aria-hidden="true" className="material-symbols-outlined text-sm text-primary">
              {icon}
            </span>
          )}
          <h2
            id={titleId}
            className="font-headline text-[11px] font-bold uppercase tracking-widest text-primary whitespace-nowrap"
          >
            {title}
          </h2>
        </div>
        {aux && (
          <div className="flex items-center gap-2 text-[10px] font-label text-outline min-w-0 truncate">
            {aux}
          </div>
        )}
      </div>
      {fit ? (
        // A body that scrolls on its own must take keyboard focus, or rows below the fold are mouse-only.
        <div role="group" aria-labelledby={titleId} tabIndex={0} className={`flex-1 ${bodyClassName} min-h-0 overflow-auto`}>
          {children}
        </div>
      ) : (
        <div className={`flex-1 ${bodyClassName}`}>{children}</div>
      )}
    </section>
  );
}
