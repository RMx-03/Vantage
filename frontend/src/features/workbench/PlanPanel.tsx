import type { ReactNode } from 'react';
import { ApiError } from '../../api/researchRuns';
import { SURVIVORSHIP_LABEL, type ExperimentSpec } from '../../types/experiments';
import { formatUtcDate } from '../research/dateFormatters';
import ReportPanel from '../research/report/ReportPanel';
import type { FormErrors } from './specBuilder';
import type { useExperimentPlan } from './useExperimentPlan';

const MAX_NAMED = 6;
const number = (n: number) => n.toLocaleString('en-US');
const B = ({ children }: { children: ReactNode }) => <b className="text-on-surface">{children}</b>;

/** The experiment in one sentence, from the same values the simulation gets. */
function Description({ spec: { symbols, strategy, start, end, benchmark, cost_bps } }: { spec: ExperimentSpec }) {
  const more = symbols.length - MAX_NAMED;
  const names = <B>{symbols.slice(0, MAX_NAMED).join(', ') + (more > 0 ? ` and ${more} more` : '')}</B>;
  const one = symbols.length === 1;
  return (
    <p className="font-body text-sm leading-relaxed text-on-surface-variant">
      {strategy.template === 'buy_and_hold' &&
        (one ? <>Start with {names} and hold it to the end,</> : <>Start with equal parts of {names} and hold them to the end,</>)}
      {strategy.template === 'sma_crossover' && (
        <>
          Hold {!one && 'each of '}
          {names} while its <B>{strategy.fast}</B>-session average is above its <B>{strategy.slow}</B>-session one,
          otherwise cash,
        </>
      )}
      {strategy.template === 'momentum_top_k' && (
        <>
          At each month end, hold the top <B>{strategy.k}</B> of {names} by <B>{strategy.lookback}</B>-session return,
          leaving out the last 21 sessions,
        </>
      )}{' '}
      from <B>{formatUtcDate(start)}</B> to <B>{end ? formatUtcDate(end) : 'the latest session'}</B>, against{' '}
      <B>{benchmark}</B>, at <B>{cost_bps} bps</B> per side.
    </p>
  );
}

/** Beside the form: what the experiment will do and how large it is, what is missing, and Run. */
export default function PlanPanel({
  state: { spec, plan, error: planError, updating },
  missing,
  attempt,
  startError,
  submitting,
  onClear,
  canClear,
}: {
  state: ReturnType<typeof useExperimentPlan>;
  /** What the form still needs before it can run. */
  missing: FormErrors;
  /** Counts the tries to run, so a repeated failure inserts a fresh alert that is announced. */
  attempt: number;
  startError: Error | null;
  submitting: boolean;
  onClear: () => void;
  canClear: boolean;
}) {
  const needs = Object.entries(missing);
  const error = startError ?? planError;
  const rows: [string, string | undefined][] = [
    ['Sessions', plan && number(plan.sessions)],
    ['Warm-up sessions', plan && number(plan.warmup_sessions)],
    ['Walk-forward windows', plan && number(plan.windows)],
    ['Candidates', plan && number(plan.candidates)],
    ['Engine runs', plan && number(plan.engine_invocations)],
    ['Data from', plan && formatUtcDate(plan.fetch_start)],
    ['End', plan && formatUtcDate(plan.end)],
  ];
  return (
    <ReportPanel title="Plan" aux="Updates as you type" bodyClassName="flex flex-col">
      <div className="flex-1 flex flex-col gap-3 p-3">
        {spec ? (
          <Description spec={spec} />
        ) : (
          <p className="font-body text-sm leading-relaxed text-on-surface-variant">
            Choose symbols and a start date to see what this experiment will do.
          </p>
        )}
        <table className={`w-full border-collapse transition-opacity ${updating ? 'opacity-50' : ''}`} aria-busy={updating}>
          <tbody>
            {rows.map(([term, value]) => (
              <tr key={term} className="h-7.5 border-b border-outline-variant/25 last:border-0 font-label">
                <th scope="row" className="text-left text-xs font-normal text-on-surface-variant">
                  {term}
                </th>
                <td className="text-right text-[13px] font-medium tabular-nums text-on-surface">{value ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {plan && plan.warnings.length > 0 && (
          <ul className="flex flex-col gap-1 font-body text-xs text-on-surface-variant">
            {plan.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
        {error && (
          <div
            role={startError ? 'alert' : undefined}
            className="border border-error-container bg-error-container/30 p-3 font-body text-xs text-error"
          >
            <p>{error instanceof ApiError ? error.error.message : 'The request failed.'}</p>
            {error instanceof ApiError && (
              <p className="mt-1 text-[10px] font-label uppercase tracking-widest">{error.error.code}</p>
            )}
          </div>
        )}
        <div className="mt-auto flex flex-col gap-2">
          {needs.length > 0 &&
            (attempt > 0 ? (
              <p key={attempt} role="alert" className="font-body text-xs text-error">
                Fix the marked fields to run the simulation.
              </p>
            ) : (
              <div className="font-body text-xs text-on-surface-variant">
                <h3 className="mb-1 font-label text-[10px] uppercase tracking-widest text-outline">Still needed</h3>
                <ul className="flex flex-col gap-0.5">
                  {needs.map(([field, message]) => (
                    <li key={field}>{message}</li>
                  ))}
                </ul>
              </div>
            ))}
          <button
            type="submit"
            disabled={submitting}
            className="h-10 bg-primary text-on-primary font-label text-xs font-bold uppercase tracking-widest hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? 'Starting…' : 'Run simulation'}
          </button>
          <button
            type="button"
            onClick={onClear}
            disabled={!canClear || submitting}
            className="h-8 font-label text-[11px] uppercase tracking-widest text-on-surface-variant hover:text-on-surface transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Clear form
          </button>
        </div>
      </div>
      <div className="shrink-0 px-3 py-1.5 border-t border-outline-variant/40 font-label text-[10px] text-outline">
        <p>{SURVIVORSHIP_LABEL}</p>
        <p>Results describe the past only.</p>
      </div>
    </ReportPanel>
  );
}
