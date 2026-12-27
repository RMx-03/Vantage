import { formatRunDay } from '../dateFormatters';

const format = (options: Intl.NumberFormatOptions) => {
  const formatter = new Intl.NumberFormat('en-US', options);
  return (v: number) => formatter.format(v).replace('-', '−');
};
const dollars = { style: 'currency', currency: 'USD' } as const;
const whole = format({ ...dollars, maximumFractionDigits: 0 });
const compact = format({ ...dollars, notation: 'compact', minimumFractionDigits: 1, maximumFractionDigits: 1 });
const trillions = format({ ...dollars, notation: 'compact', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** An amount of money, short enough for a table: $171,200, $96.1M, $3.45T. */
export const money = (v: number) => {
  const size = Math.abs(v);
  return (size < 1e6 ? whole : size < 1e12 ? compact : trillions)(v);
};
/** A price or an amount per share. */
export const perShare = format(dollars);
export const percent = format({ style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const count = format({ maximumFractionDigits: 0 });

/** The change from `before`, or null where a percentage would mislead: from nothing, or from a loss. */
export const growth = (now: number | null, before: number | null | undefined) =>
  now !== null && before != null && before > 0 ? now / before - 1 : null;

const SOURCES: Record<string, string> = { alpaca: 'Alpaca', edgar: 'SEC EDGAR', fixture: 'Sample data' };
export const sourceName = (provider: string) => SOURCES[provider] ?? provider;
/** Where a panel's data came from, and the viewer's own day it was read. */
export const readFrom = ({ provider, retrieved_at }: { provider: string; retrieved_at: string }) =>
  `Source: ${sourceName(provider)}, read ${formatRunDay(retrieved_at)}`;
