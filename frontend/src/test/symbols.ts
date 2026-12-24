import type { ResearchRun, ResearchSymbol } from '../types/research';

const LISTED = ['return_1_session', 'return_5_sessions', 'return_20_sessions', 'excess_return_20_vs_spy'];

/** What GET /research-runs/symbols answers for these runs (newest first). */
export function toSymbols(runs: readonly ResearchRun[]): ResearchSymbol[] {
  return [...new Set(runs.map((run) => run.symbol))].map((symbol) => {
    const own = runs.filter((run) => run.symbol === symbol);
    const done = own.find((run) => run.workflow_status === 'succeeded');
    return {
      symbol,
      run_count: own.length,
      newest: { run_id: own[0].run_id, created_at: own[0].created_at, workflow_status: own[0].workflow_status },
      completed: done
        ? {
            run_id: done.run_id,
            as_of: done.as_of,
            research_status: done.research_status,
            last_close: done.last_close ?? null,
            price_quality: done.data_quality?.prices ?? null,
            returns: done.metrics.filter((m) => LISTED.includes(m.key)),
          }
        : null,
    };
  });
}
