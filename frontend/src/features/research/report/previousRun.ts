import type { ResearchRun } from '../../../types/research';

/** Market date first, then creation time; ISO strings differ in offset style, so parse them. */
const order = (r: ResearchRun): [number, number] => [
  Date.parse(r.as_of ?? r.created_at),
  Date.parse(r.created_at),
];

const before = (a: ResearchRun, b: ResearchRun): boolean => {
  const [x, y] = [order(a), order(b)];
  return x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]);
};

/** The newest completed run with metrics, of the same symbol, strictly earlier than `run`. */
export function previousRun(run: ResearchRun, history: readonly ResearchRun[]): ResearchRun | null {
  let best: ResearchRun | null = null;
  for (const r of history) {
    if (
      r.run_id === run.run_id ||
      r.symbol !== run.symbol ||
      r.workflow_status !== 'succeeded' ||
      r.metrics.length === 0 ||
      !before(r, run)
    )
      continue;
    if (!best || before(best, r)) best = r;
  }
  return best;
}
