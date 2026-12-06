import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { msFailed, msReviewRunV3 } from '../../../test/fixtures';
import ReceiptDrawer from './ReceiptDrawer';

describe('ReceiptDrawer', () => {
  it('renders nothing while closed', () => {
    render(<ReceiptDrawer run={msReviewRunV3} open={false} onClose={vi.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens a dialog holding Snapshot provenance and Run details', () => {
    render(<ReceiptDrawer run={msReviewRunV3} open onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Run receipt' });
    expect(within(dialog).getByRole('heading', { name: 'Snapshot provenance' })).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: 'Run details' })).toBeInTheDocument();
    expect(within(dialog).getAllByText(msReviewRunV3.run_id).length).toBeGreaterThan(0);
  });

  it('shows a receipt icon in its header, not the history icon', () => {
    render(<ReceiptDrawer run={msReviewRunV3} open onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Run receipt' });
    expect(dialog.querySelector('.lucide-receipt-text')).toBeInTheDocument();
    expect(dialog.querySelector('.lucide-history')).not.toBeInTheDocument();
  });

  it('keeps a missing snapshot visible as not recorded', () => {
    render(<ReceiptDrawer run={msFailed} open onClose={vi.fn()} />);
    expect(screen.getByText('Snapshot provenance was not recorded for this run.')).toBeInTheDocument();
  });

  it('closes from its close button', async () => {
    const onClose = vi.fn();
    render(<ReceiptDrawer run={msReviewRunV3} open onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'Close run receipt' }));
    expect(onClose).toHaveBeenCalled();
  });
});
