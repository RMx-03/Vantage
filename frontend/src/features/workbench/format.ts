import type { StrategyParams } from '../../types/experiments';

type Maybe = number | null | undefined;

export const num = (n: Maybe, digits = 2): string =>
  n === null || n === undefined
    ? '—'
    : n
        .toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
        .replace('-', '−');

export const pct = (n: Maybe): string => (n === null || n === undefined ? '—' : `${num(n * 100)}%`);

/** A gain or loss, which says its direction in writing too. */
export const signedPct = (n: Maybe): string => `${n && n > 0 ? '+' : ''}${pct(n)}`;

export function describeStrategy(params: StrategyParams): string {
  if (params.template === 'sma_crossover')
    return `MA crossover ${params.fast}/${params.slow}`;
  if (params.template === 'momentum_top_k')
    return `Momentum top ${params.k}, ${params.lookback}-session lookback`;
  return 'Equal-weight hold';
}
