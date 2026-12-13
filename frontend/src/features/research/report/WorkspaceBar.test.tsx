import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import WorkspaceBar from './WorkspaceBar';

function Harness({
  onSubmit = vi.fn(),
  onViewHistory = vi.fn(),
  onNewResearch = vi.fn(),
  submitting = false,
}: {
  onSubmit?: () => void;
  onViewHistory?: () => void;
  onNewResearch?: () => void;
  submitting?: boolean;
}) {
  const [value, setValue] = useState('');
  return (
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
      onNewResearch={onNewResearch}
    />
  );
}

describe('WorkspaceBar', () => {
  it('offers New research beside View History, outside the form submit', async () => {
    const onNewResearch = vi.fn();
    const onSubmit = vi.fn();
    render(<Harness onNewResearch={onNewResearch} onSubmit={onSubmit} />);
    await userEvent.click(screen.getByRole('button', { name: 'New research' }));
    expect(onNewResearch).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('labels the input exactly as the hero does', () => {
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
