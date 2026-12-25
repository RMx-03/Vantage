import { useId, type ReactNode } from 'react';
import ReportPanel from '../features/research/report/ReportPanel';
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

// Each drawing is the layout itself, in the proportions its panels have on screen.
const MODES: { value: ReportMode; title: string; description: string; shape: string }[] = [
  {
    value: 'A',
    title: 'Workstation',
    description: 'Chart and reasons, metrics, then AI and sources, side by side.',
    shape: 'M4 4h39v33H4zM4 40h39v20H4zM46 4h30v56H46zM79 4h21v56H79z',
  },
  {
    value: 'B',
    title: 'Quadrants',
    description: 'Four equal panels: chart, reasons and AI, metrics, and sources.',
    shape: 'M4 4h46v26H4zM54 4h46v26H54zM4 34h46v26H4zM54 34h46v26H54z',
  },
  {
    value: 'C',
    title: 'Snapshot sheet',
    description: 'Every metric on top, then a wide chart beside reasons, AI and sources.',
    shape: 'M4 4h96v22H4zM4 30h62v30H4zM70 30h30v30H70z',
  },
  {
    value: 'D',
    title: 'Stacked',
    description: 'One panel after another. The page scrolls.',
    shape: 'M20 4h64v18H20zM20 25h64v12H20zM20 40h64v12H20zM20 55h64v9H20z',
  },
];

const PREVIEW = 'w-26 h-16 shrink-0 bg-surface border border-outline-variant/40';

/** A native radio drawn as a card: a preview, the title that names it and the description of it. */
function Option({
  name,
  value,
  checked,
  onSelect,
  title,
  description,
  children,
}: {
  name: string;
  value: string;
  checked: boolean;
  onSelect: () => void;
  title: string;
  description: string;
  /** The preview. */
  children: ReactNode;
}) {
  const id = useId();
  return (
    <label
      className={`border p-3 flex items-center gap-3.5 cursor-pointer transition-colors has-focus-visible:ring-1 has-focus-visible:ring-primary ${
        checked ? 'border-primary bg-surface-container-high' : 'border-outline-variant bg-surface-container hover:border-outline'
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
      {children}
      <span className="flex-1 min-w-0 flex flex-col gap-0.5">
        <span className="flex items-center justify-between gap-2">
          <span id={`${id}-title`} className="font-headline text-[13px] font-bold text-on-surface">
            {title}
          </span>
          <span aria-hidden="true" className={`w-3 h-3 border shrink-0 ${checked ? 'bg-primary border-primary' : 'border-outline'}`} />
        </span>
        <span id={`${id}-desc`} className="font-body text-xs text-on-surface-variant">
          {description}
        </span>
      </span>
    </label>
  );
}

/** A choice between cards, named and explained above them. */
function Choice({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  const id = useId();
  return (
    <fieldset aria-labelledby={id}>
      <h3 id={id} className="font-headline text-[13px] font-bold text-on-surface">
        {title}
      </h3>
      <p className="mb-2.5 font-body text-xs text-on-surface-variant">{note}</p>
      <div className="grid gap-2 @lg:grid-cols-2">{children}</div>
    </fieldset>
  );
}

/** Settings › Display: gain and loss colours and the report's layout, saved in this browser. */
export default function DisplaySettings() {
  const direction = useDisplayPreference('direction');
  const mode = useDisplayPreference('mode');

  return (
    <ReportPanel title="Display" aux="Saved in this browser">
      <div className="@container flex flex-col gap-5">
        <Choice title="Gain and loss colours" note="Signs and arrows always show, whichever you choose.">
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
              <span
                data-dir={d.value}
                className={`${PREVIEW} flex flex-col justify-center gap-0.5 px-2.5 font-label font-bold text-sm tabular-nums whitespace-nowrap`}
              >
                <SignedValue value={1.99} formatted="1.99%" />
                <SignedValue value={-9.52} formatted="-9.52%" />
              </span>
            </Option>
          ))}
        </Choice>

        <div>
          <Choice
            title="Report layout"
            note="How a research report opens. The buttons in a report change it for that session only."
          >
            {MODES.map((m) => (
              <Option
                key={m.value}
                name="mode"
                value={m.value}
                checked={mode === m.value}
                onSelect={() => writeDisplayPreferences({ mode: m.value })}
                title={m.title}
                description={m.description}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 104 64"
                  className={`${PREVIEW} ${mode === m.value ? 'fill-outline' : 'fill-outline-variant'}`}
                >
                  <path d={m.shape} />
                </svg>
              </Option>
            ))}
          </Choice>
          <p className="mt-2 font-body text-xs text-on-surface-variant">
            Windows smaller than 1280 × 700 always use Stacked.
          </p>
        </div>
      </div>
    </ReportPanel>
  );
}
