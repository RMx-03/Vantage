import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import WorkspaceBar from './WorkspaceBar';

function Harness({
  onSubmit = vi.fn(),
  onViewHistory = vi.fn(),
  onSymbols,
  submitting = false,
}: {
  onSubmit?: () => void;
  onViewHistory?: () => void;
  onSymbols?: () => void;
  submitting?: boolean;
}) {
  const [value, setValue] = useState('');
  return (
    <MemoryRouter>
      <WorkspaceBar
        value={value}
        onChange={setValue}
        onSubmit={(e) => {
          e?.preventDefault();
          onSubmit();
        }}
        recent={['MS', 'MSFT']}
        onPickRecent={setValue}
        submitting={submitting}
        valid={/^[A-Z][A-Z0-9.]{0,9}$/.test(value.trim().toUpperCase())}
        onViewHistory={onViewHistory}
        onSymbols={onSymbols}
      />
    </MemoryRouter>
  );
}

describe('WorkspaceBar', () => {
  it('offers the way back to the symbols only away from home, outside the form submit', async () => {
    const onSymbols = vi.fn();
    const onSubmit = vi.fn();
    const { unmount } = render(<Harness />);
    expect(screen.queryByRole('link', { name: 'Symbols' })).toBeNull();
    unmount();
    render(<Harness onSymbols={onSymbols} onSubmit={onSubmit} />);
    const link = screen.getByRole('link', { name: 'Symbols' });
    expect(link).toHaveAttribute('href', '/app/research');
    await userEvent.click(link);
    expect(onSymbols).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('labels the input', () => {
    render(<Harness />);
    expect(screen.getByLabelText('US equity symbol')).toBeInTheDocument();
  });

  it('submits only a valid symbol', async () => {
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    const run = screen.getByRole('button', { name: 'Run research' });
    expect(run).toBeDisabled();
    await userEvent.type(screen.getByLabelText('US equity symbol'), 'aapl{Enter}');
    expect(run).toBeEnabled();
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('disables Run research while a run is being created', async () => {
    render(<Harness submitting />);
    await userEvent.type(screen.getByLabelText('US equity symbol'), 'AAPL');
    expect(screen.getByRole('button', { name: 'Run research' })).toBeDisabled();
  });

  it('fills the input from a Recent chip', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: '$MSFT' }));
    expect(screen.getByLabelText('US equity symbol')).toHaveValue('MSFT');
  });

  it('opens history from View History', async () => {
    const onViewHistory = vi.fn();
    render(<Harness onViewHistory={onViewHistory} />);
    await userEvent.click(screen.getByRole('button', { name: 'View History' }));
    expect(onViewHistory).toHaveBeenCalledOnce();
  });
});
