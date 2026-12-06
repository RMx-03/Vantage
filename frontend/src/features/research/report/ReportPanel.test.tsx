import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ReportPanel from './ReportPanel';

describe('ReportPanel', () => {
  it('is a region named by its title, with the aux slot and body', () => {
    render(
      <ReportPanel title="Metrics" icon="table_rows" aux="eod-metrics-v3">
        <p>body</p>
      </ReportPanel>,
    );
    const region = screen.getByRole('region', { name: 'Metrics' });
    expect(region).toHaveTextContent('eod-metrics-v3');
    expect(region).toHaveTextContent('body');
  });

  it('lets the body scroll internally only in fit mode', () => {
    const { rerender } = render(<ReportPanel title="Metrics">body</ReportPanel>);
    const body = () => screen.getByText('body');
    expect(body()).not.toHaveClass('overflow-auto');
    rerender(<ReportPanel title="Metrics" fit>body</ReportPanel>);
    expect(body()).toHaveClass('min-h-0', 'overflow-auto');
  });

  it('lets the keyboard reach a fit-mode body that scrolls, named by the panel title', () => {
    const { rerender } = render(<ReportPanel title="Metrics">body</ReportPanel>);
    expect(screen.getByText('body')).not.toHaveAttribute('tabindex');
    rerender(<ReportPanel title="Metrics" fit>body</ReportPanel>);
    const scroller = screen.getByRole('group', { name: 'Metrics' });
    expect(scroller).toHaveTextContent('body');
    expect(scroller).toHaveAttribute('tabindex', '0');
  });
});
