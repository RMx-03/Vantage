import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ReportLoadBoundary from './ReportLoadBoundary';

function Report({ broken }: { broken: boolean }) {
  if (broken) throw new Error('chunk failed');
  return <p>Report body</p>;
}

describe('ReportLoadBoundary', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows the error box, then clears it when another run opens', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(
      <ReportLoadBoundary resetKey="run-a">
        <Report broken />
      </ReportLoadBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to load research run.');

    rerender(
      <ReportLoadBoundary resetKey="run-a">
        <Report broken={false} />
      </ReportLoadBoundary>,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();

    rerender(
      <ReportLoadBoundary resetKey="run-b">
        <Report broken={false} />
      </ReportLoadBoundary>,
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Report body')).toBeInTheDocument();
  });
});
