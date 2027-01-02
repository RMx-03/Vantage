import { describe, expect, it } from 'vitest';
import { exampleRun, FAULTS, type Fault } from './exampleRun';

const shown = (fault: Fault) => {
  const { status, figures } = exampleRun(fault);
  const pct = (v: number | null) => (v === null ? null : (v * 100).toFixed(2));
  return [status, pct(figures.day), pct(figures.twentyDays), pct(figures.volatility), pct(figures.deepestFall)];
};

describe('the example run', () => {
  // The same rules as backend metrics.py and policy.py, worked out separately in Python for this run.
  it.each<[Fault, (string | null)[]]>([
    ['none', ['informational', '0.81', '9.12', '21.58', '-2.77']],
    ['gap', ['insufficient_data', '0.81', null, null, null]],
    ['drop', ['review', '0.81', '-3.63', '47.96', '-12.39']],
    ['news', ['review', '0.81', '9.12', '21.58', '-2.77']],
    ['ai', ['review', '0.81', '9.12', '21.58', '-2.77']],
  ])('with "%s" gives the status and figures the server would', (fault, expected) => {
    expect(shown(fault)).toEqual(expected);
  });

  it('loses exactly one price, and only when that is the fault', () => {
    expect(exampleRun('gap').closes.filter((c) => c === null)).toHaveLength(1);
    expect(exampleRun('none').closes).not.toContain(null);
  });

  it('offers every fault with a name and a reason', () => {
    expect(FAULTS.map((f) => f.id)).toEqual(['none', 'gap', 'drop', 'news', 'ai']);
    for (const { id } of FAULTS) expect(exampleRun(id).why).not.toBe('');
  });
});
