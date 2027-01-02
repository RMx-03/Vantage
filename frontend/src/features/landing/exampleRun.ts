import type { ResearchStatus } from '../../types/research';

/**
 * One invented run for the public page: real prices may not be shown to the public (README, Data terms).
 * The sums and limits follow metrics.py and policy.py, and nothing else keeps them in step.
 */
export const DATES = [
  'Dec 2', 'Dec 3', 'Dec 4', 'Dec 7', 'Dec 8', 'Dec 9', 'Dec 10', 'Dec 11', 'Dec 14', 'Dec 15', 'Dec 16',
  'Dec 17', 'Dec 18', 'Dec 21', 'Dec 22', 'Dec 23', 'Dec 24', 'Dec 28', 'Dec 29', 'Dec 30', 'Dec 31',
];
const CLOSES = [
  61.84, 62.55, 61.9, 62.71, 63.98, 63.42, 64.65, 64.1, 62.86, 63.35, 64.72, 65.6, 64.83, 65.91, 66.42, 65.38,
  65.97, 67.12, 66.2, 66.94, 67.48,
];
export const SPY_CLOSES = [
  700, 703.1, 701.4, 704.9, 706.2, 704, 707.7, 706.1, 701.8, 703, 706.6, 708.9, 706.3, 709.1, 710.8, 708.2, 709.9,
  712.4, 710, 711.7, 713.3,
];
/** The day whose price goes missing, and the day of the 11% fall. */
export const LOST_DAY = DATES.indexOf('Dec 18');
const FALL_DAY = DATES.indexOf('Dec 22');

export type Fault = 'none' | 'gap' | 'drop' | 'news' | 'ai';

export const FAULTS: { id: Fault; name: string }[] = [
  { id: 'none', name: 'As it arrived' },
  { id: 'gap', name: 'Lose one price' },
  { id: 'drop', name: 'Fall 11% in a day' },
  { id: 'news', name: 'Cut the news' },
  { id: 'ai', name: 'Cut the AI' },
];

const OUTCOMES: Record<Fault, { status: ResearchStatus; why: string }> = {
  none: { status: 'informational', why: 'All five checks are clear. That describes the data, not the company.' },
  gap: { status: 'insufficient_data', why: 'One price is missing, so the 20-day figures stay empty.' },
  drop: { status: 'review', why: 'Volatility is above the 40% limit.' },
  news: { status: 'review', why: 'The news source failed. Every figure stays.' },
  ai: { status: 'review', why: 'The AI did not answer. Every figure stays.' },
};

export interface Figures {
  day: number;
  /** These three need all 21 closes; null when one is missing. */
  twentyDays: number | null;
  volatility: number | null;
  deepestFall: number | null;
}

function figuresFor(closes: (number | null)[]): Figures {
  const known = closes.filter((c) => c !== null);
  const last = known[known.length - 1];
  const day = last / known[known.length - 2] - 1;
  if (known.length < closes.length) return { day, twentyDays: null, volatility: null, deepestFall: null };

  const logs = known.slice(1).map((c, i) => Math.log(c / known[i]));
  const mean = logs.reduce((a, b) => a + b, 0) / logs.length;
  const variance = logs.reduce((a, b) => a + (b - mean) ** 2, 0) / (logs.length - 1);
  let peak = 0;
  const falls = known.map((c) => c / (peak = Math.max(peak, c)) - 1);
  return {
    day,
    twentyDays: last / known[0] - 1,
    volatility: Math.sqrt(variance * 252),
    deepestFall: Math.min(...falls),
  };
}

export function exampleRun(fault: Fault) {
  const fall = (CLOSES[FALL_DAY - 1] * 0.89) / CLOSES[FALL_DAY];
  const closes = CLOSES.map((c, i) => {
    if (fault === 'gap' && i === LOST_DAY) return null;
    return fault === 'drop' && i >= FALL_DAY ? c * fall : c;
  });
  return { closes, figures: figuresFor(closes), ...OUTCOMES[fault] };
}
