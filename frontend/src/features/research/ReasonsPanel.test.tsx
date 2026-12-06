import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ReasonsPanel from './ReasonsPanel';
import type { Reason } from '../../types/research';

const volatility =
  '20-session annualized volatility (44.3%) exceeds the 40.0% policy threshold.';

const elevatedVolatility: Reason = {
  code: 'ELEVATED_VOLATILITY',
  label: 'Elevated volatility',
  severity: 'warning',
  description: volatility,
  metric_keys: ['volatility_20d_annualized'],
  evidence_ids: [],
  policy_version: 'research-policy-v2',
  threshold: 0.4,
};

describe('ReasonsPanel', () => {
  it('shows a warning that repeats a reason description only once', () => {
    render(<ReasonsPanel reasons={[elevatedVolatility]} warnings={[volatility]} />);

    expect(screen.getAllByText(volatility)).toHaveLength(1);
    expect(screen.queryByText('Notice:')).not.toBeInTheDocument();
  });

  it('still shows a warning that no reason describes as a notice', () => {
    const extra = 'Interpretation abstained: evidence was not company specific.';
    render(<ReasonsPanel reasons={[elevatedVolatility]} warnings={[volatility, extra]} />);

    expect(screen.getAllByText(volatility)).toHaveLength(1);
    expect(screen.getByText(extra)).toBeVisible();
    expect(screen.getAllByText('Notice:')).toHaveLength(1);
  });
});
