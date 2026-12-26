import type { ResearchMetric } from '../../../types/research';

const ratio = new Intl.NumberFormat('en-US', {
  style: 'percent',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const twoDp = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
/** A small fall can round to "-0.00"; zero has no sign. */
const unsignedZero = (text: string) => text.replace(/^-(?=[0.]+%?$)/, '');

/**
 * A metric value in its unit, or null when the API has no value (callers show
 * "Unavailable"). Same rules as the legacy metrics panel, which phase 8 deletes.
 */
export function formatMetricValue(value: number | null, unit: ResearchMetric['unit']): string | null {
  if (value === null || Number.isNaN(value)) return null;
  switch (unit) {
    case 'ratio':
      return unsignedZero(ratio.format(value));
    case 'percent':
      return unsignedZero(`${twoDp.format(value)}%`);
    case 'usd':
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        notation: value >= 1_000_000 ? 'compact' : 'standard',
        maximumFractionDigits: 2,
      }).format(value);
    case 'count':
    case 'sessions':
      return whole.format(value);
    case 'index':
      return unsignedZero(twoDp.format(value));
    default:
      return String(value);
  }
}
