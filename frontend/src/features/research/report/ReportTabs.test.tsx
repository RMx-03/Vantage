import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ReportTabs, { type ReportTab } from './ReportTabs';

const tabs: ReportTab[] = [
  { id: 'ai', label: 'Interpretation', content: <p>ai body</p> },
  { id: 'reasons', label: 'Reasons', content: <p>reasons body</p> },
  { id: 'sources', label: 'Sources', content: <p>sources body</p> },
];

function Controlled({ initial = 'ai', list = tabs }: { initial?: string; list?: ReportTab[] }) {
  const [tab, setTab] = useState(initial);
  return <ReportTabs label="Report detail" tabs={list} active={tab} onChange={setTab} />;
}

describe('ReportTabs', () => {
  it('exposes tablist, tabs and a labelled tabpanel', () => {
    render(<Controlled />);
    expect(screen.getByRole('tablist', { name: 'Report detail' })).toBeInTheDocument();
    const ai = screen.getByRole('tab', { name: 'Interpretation' });
    expect(ai).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Reasons' })).toHaveAttribute('aria-selected', 'false');
    const panel = screen.getByRole('tabpanel', { name: 'Interpretation' });
    expect(ai).toHaveAttribute('aria-controls', panel.id);
    expect(panel).toHaveTextContent('ai body');
    expect(screen.queryByText('reasons body')).not.toBeInTheDocument();
  });

  it('switches on click', async () => {
    const onChange = vi.fn();
    render(<ReportTabs tabs={tabs} active="ai" onChange={onChange} label="Report detail" />);
    await userEvent.click(screen.getByRole('tab', { name: 'Sources' }));
    expect(onChange).toHaveBeenCalledWith('sources');
  });

  it('moves selection and focus with Left, Right, Home and End', async () => {
    render(<Controlled />);
    await userEvent.click(screen.getByRole('tab', { name: 'Interpretation' }));
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Reasons' })).toHaveFocus();
    expect(screen.getByRole('tabpanel')).toHaveTextContent('reasons body');
    await userEvent.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Sources' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Interpretation' })).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Sources' })).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: 'Interpretation' })).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps only the selected tab in the tab order', () => {
    render(<Controlled />);
    expect(screen.getByRole('tab', { name: 'Interpretation' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: 'Reasons' })).toHaveAttribute('tabindex', '-1');
  });

  it('falls back to the first tab when the layout lacks the requested one', () => {
    render(<Controlled initial="sources" list={tabs.slice(0, 2)} />);
    expect(screen.getByRole('tab', { name: 'Interpretation' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('ai body');
  });

  it('lets the tab row scroll sideways without a vertical scrollbar', () => {
    render(<Controlled />);
    expect(screen.getByRole('tablist')).toHaveClass('overflow-x-auto', 'overflow-y-hidden');
  });
});
