import { describe, expect, it } from 'vitest';
import { formatMetricValue } from './formatMetric';

describe('formatMetricValue', () => {
  it('formats each unit', () => {
    expect(formatMetricValue(-0.09515, 'ratio')).toBe('-9.52%');
    expect(formatMetricValue(4.2, 'percent')).toBe('4.20%');
    expect(formatMetricValue(1212515949.6, 'usd')).toBe('$1.21B');
    expect(formatMetricValue(950.5, 'usd')).toBe('$950.50');
    expect(formatMetricValue(1234, 'count')).toBe('1,234');
    expect(formatMetricValue(21, 'sessions')).toBe('21');
    expect(formatMetricValue(17.456, 'index')).toBe('17.46');
  });

  it('writes a fall that rounds to zero without a minus sign', () => {
    expect(formatMetricValue(-0.00001, 'ratio')).toBe('0.00%');
    expect(formatMetricValue(-0.00006, 'ratio')).toBe('-0.01%');
  });

  it('returns null for a missing value, never zero', () => {
    expect(formatMetricValue(null, 'ratio')).toBeNull();
    expect(formatMetricValue(Number.NaN, 'count')).toBeNull();
  });
});
