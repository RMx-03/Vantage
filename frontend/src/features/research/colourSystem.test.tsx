import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusChip } from '../../components/ui';
import type { DataQuality, Reason, ResearchMetric } from '../../types/research';
import DataQualityPanel from './DataQualityPanel';
import ReasonsPanel from './ReasonsPanel';
import ResearchMetrics from './ResearchMetrics';

const metric = (over: Partial<ResearchMetric>): ResearchMetric => ({
  key: 'return_20_sessions',
  label: '20-Session Return',
  value: -0.0952,
  unit: 'ratio',
  window_sessions: 20,
  as_of: '2026-11-27T21:00:00Z',
  calculation_version: 'eod-metrics-v5',
  quality: 'fresh',
  ...over,
});

const tileOf = (label: string) => screen.getByTitle(label).closest('div.flex.flex-col') as HTMLElement;

describe('status chip colours', () => {
  it.each([
    ['informational', 'informational', 'text-sev-info'],
    ['review', 'review', 'text-sev-warn'],
    ['insufficient_data', 'insufficient data', 'text-sev-block'],
    ['failed', 'failed', 'text-sev-block'],
  ] as const)('%s keeps its words and gains its severity colour', (status, text, className) => {
    render(<StatusChip status={status} />);
    expect(screen.getByText(text)).toHaveClass(className);
  });
});

describe('metric tiles', () => {
  it('shows a fall with a down arrow and a true minus sign', () => {
    render(<ResearchMetrics metrics={[metric({})]} version="eod-metrics-v5" />);
    const tile = tileOf('20-Session Return');
    expect(tile).toHaveTextContent('▼ −9.52%');
    expect(within(tile).getByText('−9.52%', { exact: false })).toHaveClass('text-neg');
  });

  it('shows a rise in excess return with an up arrow and a plus sign', () => {
    render(
      <ResearchMetrics
        metrics={[metric({ key: 'excess_return_20_vs_sector', label: 'Excess vs Sector', value: 0.0829 })]}
        version="eod-metrics-v5"
      />
    );
    expect(tileOf('Excess vs Sector')).toHaveTextContent('▲ +8.29%');
  });

  it('leaves unsigned measures such as volatility without direction marks', () => {
    render(
      <ResearchMetrics
        metrics={[metric({ key: 'annualized_volatility_20', label: 'Volatility', value: 0.4435 })]}
        version="eod-metrics-v5"
      />
    );
    const tile = tileOf('Volatility');
    expect(tile).toHaveTextContent('44.35%');
    expect(tile).not.toHaveTextContent(/[▲▼]/);
  });

  it('colours a stale quality badge as a caution', () => {
    render(<ResearchMetrics metrics={[metric({ quality: 'stale' })]} version="eod-metrics-v5" />);
    expect(within(tileOf('20-Session Return')).getByText('stale')).toHaveClass('text-sev-warn');
  });
});

describe('data quality badges', () => {
  const quality: DataQuality = {
    overall: 'degraded',
    prices: 'fresh',
    news: 'partial',
    filings: 'missing',
    fundamentals: 'not_configured',
    model: 'healthy',
  };

  it('colours each state by what it means', () => {
    render(<DataQualityPanel dataQuality={quality} modelInfo={null} />);
    expect(screen.getByText('partial')).toHaveClass('text-sev-warn');
    expect(screen.getByText('degraded')).toHaveClass('text-sev-warn');
    expect(screen.getByText('fresh')).toHaveClass('text-q-fresh');
    expect(screen.getByText('healthy')).toHaveClass('text-q-fresh');
    expect(screen.getByText('missing')).toHaveClass('text-sev-block');
    expect(screen.getByText('not configured')).toHaveClass('text-outline');
  });
});

describe('reason severity', () => {
  const reason = (severity: Reason['severity'], code: string): Reason => ({
    code,
    label: code,
    severity,
    threshold: null,
    description: `${code} description`,
    metric_keys: [],
    evidence_ids: [],
    policy_version: 'research-policy-v3',
  });

  it('colours each severity badge and keeps its word', () => {
    render(
      <ReasonsPanel
        reasons={[reason('info', 'A'), reason('warning', 'B'), reason('blocking', 'C')]}
        warnings={[]}
      />
    );
    expect(screen.getByText('info')).toHaveClass('text-sev-info');
    expect(screen.getByText('warning')).toHaveClass('text-sev-warn');
    expect(screen.getByText('blocking')).toHaveClass('text-sev-block');
  });
});
