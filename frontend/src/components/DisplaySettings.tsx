import { useId, type ReactNode } from 'react';
import { SignedValue } from './ui';
import { useDisplayPreference, writeDisplayPreferences } from '../lib/displayPreferences';
import type { DirectionTheme, ReportMode } from '../types/research';

const DIRECTIONS: { value: DirectionTheme; title: string; description: string }[] = [
  { value: 'greenred', title: 'Green / red', description: 'Market convention.' },
  {
    value: 'blueorange',
    title: 'Blue / orange',
    description: 'Easier to tell apart with red-green colour blindness.',
  },
];

const MODES: { value: ReportMode; icon: string; title: string; description: string }[] = [
  {
    value: 'A',
    icon: 'view_column',
    title: 'Workstation',
    description: 'Chart and reasons · metrics table · AI and Sources tabs. Fits one screen.',
  },
  {
    value: 'B',
    icon: 'grid_view',
    title: 'Quadrants',
    description: 'Four equal panels: chart, Why and AI tabs, metrics in two short tables, and sources. Fits one screen.',
  },
  {
    value: 'C',
    icon: 'table_rows',
    title: 'Snapshot sheet',
    description: 'Every metric in a dense sheet on top, then a wide chart beside Why, AI and Sources tabs. Fits one screen.',
  },
  {
    value: 'D',
    icon: 'view_agenda',
    title: 'Stacked',
    description: 'The chart and the same panels, one after another. The page scrolls.',
  },
];

const labelClass = 'text-xs font-label text-outline uppercase tracking-widest mb-2';
const noteClass = 'text-[11px] text-outline mt-2';

/** A native radio drawn as a card; the title names it and the description describes it. */
function Option({
  name,
  value,
  checked,
  onSelect,
  icon,
  title,
  description,
  children,
}: {
  name: string;
  value: string;
  checked: boolean;
  onSelect: () => void;
  icon?: string;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <label
      className={`border p-4 flex flex-col gap-2 cursor-pointer transition-colors has-focus-visible:ring-1 has-focus-visible:ring-primary ${
        checked
          ? 'border-primary bg-surface-container-highest'
          : 'border-outline-variant/40 bg-surface-container-low hover:border-outline-variant'
      }`}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onSelect}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-desc`}
        className="sr-only"
      />
      <span className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5">
          {icon && (
            <span aria-hidden="true" className="material-symbols-outlined text-base">
              {icon}
            </span>
          )}
          <span id={`${id}-title`} className="font-label text-xs uppercase tracking-wider text-on-surface font-semibold">
            {title}
          </span>
        </span>
        <span aria-hidden="true" className={`w-3 h-3 border shrink-0 ${checked ? 'bg-primary border-primary' : 'border-outline'}`} />
      </span>
      <span id={`${id}-desc`} className="text-xs text-outline">
        {description}
      </span>
      {children}
    </label>
  );
}

/** Settings › Display: direction colours and the default report mode, saved in this browser. */
export default function DisplaySettings() {
  const direction = useDisplayPreference('direction');
  const mode = useDisplayPreference('mode');

  return (
    <section className="bg-surface-container border border-outline-variant/30 p-8 space-y-8">
      <div className="flex items-center justify-between border-b border-outline-variant/30 pb-3">
        <h2 className="text-xs uppercase font-label tracking-widest text-outline">Display preferences</h2>
        <span className="text-[10px] font-label uppercase tracking-widest text-outline">Saved in this browser</span>
      </div>

      <fieldset>
        <legend className={labelClass}>Direction colours</legend>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {DIRECTIONS.map((d) => (
            <Option
              key={d.value}
              name="direction"
              value={d.value}
              checked={direction === d.value}
              onSelect={() => writeDisplayPreferences({ direction: d.value })}
              title={d.title}
              description={d.description}
            >
              {/* data-dir pins this option's colours, whatever theme <html> uses. */}
              <span data-dir={d.value} className="flex gap-3 font-label font-bold text-sm tabular-nums">
                <SignedValue value={1.99} formatted="1.99%" />
                <SignedValue value={-9.52} formatted="-9.52%" />
              </span>
            </Option>
          ))}
        </div>
        <p className={noteClass}>Signs (+ / −) and arrows (▲ / ▼) always show, whichever colours you choose.</p>
      </fieldset>

      <fieldset>
        <legend className={labelClass}>Default report mode</legend>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {MODES.map((m) => (
            <Option
              key={m.value}
              name="mode"
              value={m.value}
              checked={mode === m.value}
              onSelect={() => writeDisplayPreferences({ mode: m.value })}
              icon={m.icon}
              title={m.title}
              description={m.description}
            />
          ))}
        </div>
        <p className={noteClass}>
          The mode buttons in a report's header switch it for this session only. Windows smaller than 1280 ×
          700 always use Stacked.
        </p>
      </fieldset>
    </section>
  );
}
