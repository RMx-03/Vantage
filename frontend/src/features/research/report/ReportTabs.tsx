import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { resolveTab } from './useReportSelection';

export interface ReportTab {
  id: string;
  label: string;
  icon?: string;
  content: ReactNode;
}

const STEP: Record<string, (i: number, n: number) => number> = {
  ArrowRight: (i, n) => (i + 1) % n,
  ArrowLeft: (i, n) => (i - 1 + n) % n,
  Home: () => 0,
  End: (_, n) => n - 1,
};

/**
 * Tabs controlled by the report selection's `tab`. A requested tab this layout lacks
 * resolves to its first tab. Arrow keys select as a click does, and move focus with it.
 */
export default function ReportTabs({
  tabs,
  active,
  onChange,
  label,
  fit = false,
  className = '',
}: {
  tabs: readonly ReportTab[];
  active: string;
  onChange: (id: string) => void;
  label: string;
  fit?: boolean;
  className?: string;
}) {
  const base = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const current = resolveTab(active, tabs.map((t) => t.id));
  const index = Math.max(0, tabs.findIndex((t) => t.id === current));
  const tabId = (id: string) => `${base}-tab-${id}`;
  const panelId = `${base}-panel`;

  const onKeyDown = (e: KeyboardEvent) => {
    const step = STEP[e.key];
    if (!step) return;
    e.preventDefault();
    const next = step(index, tabs.length);
    onChange(tabs[next].id);
    listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };

  return (
    <section
      className={`bg-surface-container-low border border-outline-variant flex flex-col min-w-0 ${fit ? 'min-h-0' : ''} ${className}`}
    >
      <div
        ref={listRef}
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="flex max-sm:flex-wrap items-end gap-1 px-1 border-b border-outline-variant/40 shrink-0 overflow-x-auto overflow-y-hidden"
      >
        {tabs.map((t) => {
          const selected = t.id === current;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={tabId(t.id)}
              aria-selected={selected}
              // Only the selected tab's panel exists, so only it points at one.
              aria-controls={selected ? panelId : undefined}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(t.id)}
              className={`h-9 px-3 -mb-px flex items-center gap-1.5 border-b-2 font-headline text-[11px] font-bold uppercase tracking-widest whitespace-nowrap ${selected ? 'border-primary text-primary' : 'border-transparent text-outline hover:text-on-surface'}`}
            >
              {t.icon && (
                <span aria-hidden="true" className="material-symbols-outlined text-sm">
                  {t.icon}
                </span>
              )}
              {t.label}
            </button>
          );
        })}
      </div>
      {tabs[index] && (
        <div
          role="tabpanel"
          id={panelId}
          aria-labelledby={tabId(current)}
          tabIndex={0}
          className={`flex-1 p-3 ${fit ? 'min-h-0 overflow-auto' : ''}`}
        >
          {tabs[index].content}
        </div>
      )}
    </section>
  );
}
