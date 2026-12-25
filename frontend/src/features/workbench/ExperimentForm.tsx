import type { ReactNode } from 'react';
import type { Template } from '../../types/experiments';
import ReportPanel from '../research/report/ReportPanel';
import CandidateInput from './CandidateInput';
import {
  MAX_SYMBOLS,
  symbolList,
  type ExperimentForm as Form,
  type FormErrors,
  type FormField,
} from './specBuilder';
import SymbolPicker from './SymbolPicker';

const INPUT =
  'w-full bg-surface-container border border-outline-variant focus:border-primary focus:outline-none text-on-surface placeholder:text-outline aria-[invalid=true]:border-error transition-colors';
const LINE = `${INPUT} h-9 px-2.5 font-label text-[13px] scheme-dark`;
const LABEL = 'font-label text-[10px] uppercase tracking-widest text-outline';

// Not ten years: price history starts in 2016, too late for the momentum template's warm-up.
const PERIODS = [1, 3, 5, 8];
const yearsAgo = (years: number): string => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate())).toISOString().slice(0, 10);
};

const TEMPLATES: { value: Template; label: string; rule: string; sketch: ReactNode }[] = [
  {
    value: 'buy_and_hold',
    label: 'Equal-weight hold',
    rule: 'Start with equal parts of every symbol and hold them to the end.',
    sketch: <path d="M2 34 16 28 28 31 42 18 54 20 70 6" />,
  },
  {
    value: 'sma_crossover',
    label: 'Moving-average crossover',
    rule: 'Hold the symbols whose fast average is above their slow one; otherwise cash.',
    sketch: (
      <>
        <path d="M2 30C16 36 24 30 34 20S56 4 70 10" />
        <path d="M2 24C20 28 34 26 46 20S62 12 70 12" strokeDasharray="4 3" className="opacity-60" />
      </>
    ),
  },
  {
    value: 'momentum_top_k',
    label: 'Momentum, top k',
    rule: 'At each month end, hold the k symbols with the strongest past return.',
    sketch: (
      <>
        <path d="M4 11h60M4 21h44" strokeWidth="6" />
        <path d="M4 31h26" strokeWidth="6" className="opacity-30" />
      </>
    ),
  },
];

/** The three numbered parts of a new experiment. The page around it holds the form element and the plan. */
export default function ExperimentForm({
  value,
  errors,
  onChange,
  onTemplate,
  ownerId,
}: {
  value: Form;
  errors: FormErrors;
  onChange: (changes: Partial<Form>) => void;
  onTemplate: (template: Template) => void;
  ownerId: string | null;
}) {
  /** What a field's label, control and message share. */
  const bind = (name: FormField, label: string, hint?: string) => ({
    label,
    hint,
    id: `exp-${name}`,
    error: errors[name],
  });
  const text = (name: FormField) => ({
    id: `exp-${name}`,
    value: value[name],
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': errors[name] ? `exp-${name}-error` : undefined,
    onChange: (e: { target: { value: string } }) => onChange({ [name]: e.target.value }),
  });
  const chips = (name: 'symbols' | 'candidates') => ({
    id: `exp-${name}`,
    value: value[name],
    invalid: Boolean(errors[name]),
    describedBy: errors[name] ? `exp-${name}-error` : undefined,
    onChange: (next: string) => onChange({ [name]: next }),
  });

  const sma = value.template === 'sma_crossover';

  return (
    <div className="@container min-w-0 flex flex-col gap-3">
      <ReportPanel title="1 · Question" aux="What do you want to learn?" bodyClassName="p-3 flex flex-col gap-2.5">
        <Field {...bind('question', 'Question')}>
          <textarea {...text('question')} rows={2} className={`${INPUT} px-2.5 py-2 font-body text-sm`} />
        </Field>
        <div className="grid gap-3 @lg:grid-cols-2">
          <Field {...bind('hypothesis', 'Hypothesis', 'optional')}>
            <textarea
              {...text('hypothesis')}
              rows={2}
              placeholder="What you expect to see, and why"
              className={`${INPUT} px-2.5 py-2 font-body text-sm`}
            />
          </Field>
          <Field {...bind('notes', 'Notes', 'optional, private')}>
            <textarea
              {...text('notes')}
              rows={2}
              placeholder="Anything to remember about this experiment"
              className={`${INPUT} px-2.5 py-2 font-body text-sm`}
            />
          </Field>
        </div>
      </ReportPanel>

      <ReportPanel
        title="2 · Symbols and period"
        aux={`${symbolList(value.symbols).length} of ${MAX_SYMBOLS}`}
        bodyClassName="p-3 flex flex-col gap-3"
      >
        <Field {...bind('symbols', 'Symbols')}>
          <SymbolPicker {...chips('symbols')} ownerId={ownerId} />
        </Field>
        <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-[auto_repeat(2,minmax(8.5rem,1fr))_repeat(2,minmax(0,1fr))]">
          <div className="col-span-2 @2xl:col-span-1 flex flex-col gap-1">
            <span id="exp-period" className={LABEL}>
              Period
            </span>
            <div role="group" aria-labelledby="exp-period" className="flex self-start h-9 border border-outline-variant">
              {PERIODS.map((years) => {
                const start = yearsAgo(years);
                const on = value.start === start && !value.end;
                return (
                  <button
                    key={years}
                    type="button"
                    aria-label={`Last ${years} ${years === 1 ? 'year' : 'years'}`}
                    aria-pressed={on}
                    onClick={() => onChange({ start, end: '' })}
                    className={`px-2.5 not-first:border-l border-outline-variant/40 font-label text-xs transition-colors ${
                      on ? 'bg-surface-container-highest font-bold text-on-surface' : 'text-outline hover:text-on-surface'
                    }`}
                  >
                    {years}Y
                  </button>
                );
              })}
            </div>
          </div>
          <Field {...bind('start', 'Start date')}>
            <input {...text('start')} type="date" className={LINE} />
          </Field>
          <Field {...bind('end', 'End date', 'or latest')}>
            <input {...text('end')} type="date" className={LINE} />
          </Field>
          <Field {...bind('benchmark', 'Benchmark')}>
            <input {...text('benchmark')} type="text" autoComplete="off" spellCheck={false} className={LINE} />
          </Field>
          <Field {...bind('cost_bps', 'Cost', 'bps per side')}>
            <input {...text('cost_bps')} type="number" className={LINE} />
          </Field>
        </div>
      </ReportPanel>

      <ReportPanel title="3 · Template" aux="The rule the simulation follows" bodyClassName="p-3 flex flex-col gap-3">
        <div role="radiogroup" aria-label="Template" className="grid gap-2 @xl:grid-cols-3">
          {TEMPLATES.map(({ value: template, label, rule, sketch }) => (
            <label
              key={template}
              className="relative flex items-start gap-3 p-2.5 border border-outline-variant bg-surface-container cursor-pointer hover:border-outline has-checked:border-primary has-checked:bg-surface-container-high has-focus-visible:ring-1 has-focus-visible:ring-primary transition-colors"
            >
              <input
                type="radio"
                name="template"
                value={template}
                checked={value.template === template}
                onChange={() => onTemplate(template)}
                aria-describedby={`exp-rule-${template}`}
                aria-label={label}
                className="sr-only"
              />
              <svg
                aria-hidden="true"
                viewBox="0 0 72 40"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                className="w-14 h-8 shrink-0 self-center text-primary @xl:hidden @4xl:block"
              >
                {sketch}
              </svg>
              <span className="min-w-0">
                <span className="block font-body text-[13px] font-bold text-on-surface">{label}</span>
                <span id={`exp-rule-${template}`} className="block font-body text-xs text-on-surface-variant">
                  {rule}
                </span>
              </span>
            </label>
          ))}
        </div>
        {value.template !== 'buy_and_hold' && (
          <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-[8.5rem_8.5rem_minmax(0,1fr)]">
            {sma ? (
              <>
                <Field {...bind('fast', 'Fast average', '5–100')}>
                  <input {...text('fast')} type="number" className={LINE} />
                </Field>
                <Field {...bind('slow', 'Slow average', '20–250')}>
                  <input {...text('slow')} type="number" className={LINE} />
                </Field>
              </>
            ) : (
              <>
                <Field {...bind('lookback', 'Lookback')}>
                  <select {...text('lookback')} className={LINE}>
                    <option value="126">126 sessions</option>
                    <option value="252">252 sessions</option>
                  </select>
                </Field>
                <Field {...bind('k', 'Top k', '1–10')}>
                  <input {...text('k')} type="number" className={LINE} />
                </Field>
              </>
            )}
            <div className="col-span-2 @2xl:col-span-1 min-w-0">
              <Field {...bind('candidates', 'Candidates', 'optional, up to 12 to compare by walk-forward')}>
                <CandidateInput
                  // Text left in the box belongs to the template it was typed for.
                  key={value.template}
                  {...chips('candidates')}
                  placeholder={sma ? 'fast / slow, e.g. 20 / 100' : 'lookback / k, e.g. 126 / 3'}
                />
              </Field>
            </div>
          </div>
        )}
      </ReportPanel>
    </div>
  );
}

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 flex flex-col gap-1">
      <label htmlFor={id} className={`${LABEL} truncate`}>
        {label}
        {hint && <span className="normal-case tracking-normal"> · {hint}</span>}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="font-body text-xs text-error">
          {error}
        </p>
      )}
    </div>
  );
}
