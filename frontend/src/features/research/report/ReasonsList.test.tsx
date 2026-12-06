import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  msAbstained,
  msFailed,
  msInsufficient,
  msReviewRunV3,
  msRunning,
  msftInformationalRunV3,
} from '../../../test/fixtures';
import { expectResearchOnlyCopy } from '../../../test/researchOnlyCopy';
import type { ResearchRun } from '../../../types/research';
import ReasonsList from './ReasonsList';

const renderList = (run: ResearchRun, selectedReason: string | null = null) => {
  const onSelectReason = vi.fn();
  const onSetFilter = vi.fn();
  const view = render(
    <ReasonsList run={run} selectedReason={selectedReason} onSelectReason={onSelectReason} onSetFilter={onSetFilter} />,
  );
  return { ...view, onSelectReason, onSetFilter };
};

const VOL = '20-session annualized volatility (44.3%) exceeds the 40.0% policy threshold.';

describe('ReasonsList', () => {
  it('renders a warning equal to a reason description once', () => {
    renderList(msReviewRunV3);
    expect(screen.getAllByText(VOL)).toHaveLength(1);
    expect(screen.queryByText(/Notice:/)).not.toBeInTheDocument();
  });

  it('renders an extra warning as a notice', () => {
    renderList({ ...msReviewRunV3, warnings: [...msReviewRunV3.warnings, 'News coverage is partial.'] });
    expect(screen.getByText('Notice:')).toBeInTheDocument();
    expect(screen.getByText('News coverage is partial.')).toBeInTheDocument();
    expect(screen.getAllByText(VOL)).toHaveLength(1);
  });

  it('draws a threshold gauge with value vs threshold text for a ratio reason', () => {
    renderList(msReviewRunV3);
    const card = screen.getByText(VOL).closest('li')!;
    expect(within(card).getByText('44.35% vs 40.0%')).toBeInTheDocument();
    expect(card.querySelector('[data-gauge]')).not.toBeNull();
  });

  it('keeps a truncated reason title and code readable on hover', () => {
    renderList(msReviewRunV3);
    const button = screen.getByRole('button', { name: /ELEVATED_VOLATILITY/ });
    const [label, code] = msReviewRunV3.reasons.filter((r) => r.code === 'ELEVATED_VOLATILITY').map((r) => [r.label, r.code])[0];
    expect(within(button).getByTitle(label)).toHaveTextContent(label);
    expect(within(button).getByTitle(code)).toHaveTextContent(code);
  });

  it('shows severity as a badge and a left rule', () => {
    renderList(msReviewRunV3);
    const card = screen.getByText(VOL).closest('li')!;
    // border-l-*, not border-*: a border-sev-* colour would also override the card's outline sides.
    expect(card).toHaveClass('border-l-2', 'border-l-sev-warn');
    expect(card).not.toHaveClass('border-sev-warn');
    expect(card.querySelector('[data-severity="warning"]')).toHaveTextContent('warning');
  });

  it('selects a reason with a pressed button', async () => {
    const { onSelectReason } = renderList(msReviewRunV3, 'NEGATIVE_NEWS_SENTIMENT');
    const vol = screen.getByRole('button', { name: /ELEVATED_VOLATILITY/ });
    expect(vol).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /NEGATIVE_NEWS_SENTIMENT/ })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(vol);
    expect(onSelectReason).toHaveBeenCalledWith('ELEVATED_VOLATILITY');
  });

  it('filters sources to a reason from its linked-sources button', async () => {
    const { onSetFilter, onSelectReason } = renderList(msReviewRunV3);
    await userEvent.click(screen.getByRole('button', { name: '3 linked sources' }));
    expect(onSetFilter).toHaveBeenCalledWith('reason:NEGATIVE_NEWS_SENTIMENT');
    expect(onSelectReason).not.toHaveBeenCalled();
  });

  it('keeps a non-gauge threshold visible as text', () => {
    renderList(msReviewRunV3);
    const card = screen.getByText(/negative news sentiment \(score/).closest('li')!;
    expect(within(card).getByText(/Threshold:/)).toHaveTextContent('Threshold: 0');
  });

  it('says so when there are no reasons', () => {
    renderList(msFailed);
    expect(screen.getByText('No explicit policy reasons recorded for this run.')).toBeInTheDocument();
  });

  it.each([
    ['review', msReviewRunV3],
    ['informational', msftInformationalRunV3],
    ['insufficient', msInsufficient],
    ['abstained', msAbstained],
    ['running', msRunning],
    ['failed', msFailed],
  ])('renders the %s state with research-only copy', (_, run) => {
    const { container } = renderList(run);
    expectResearchOnlyCopy(container, run);
  });

  it('says "1 linked source" for a single linked source', () => {
    const [first, ...rest] = msReviewRunV3.reasons;
    renderList({ ...msReviewRunV3, reasons: [{ ...first, evidence_ids: ['ev-1'] }, ...rest] });
    expect(screen.getByRole('button', { name: '1 linked source' })).toBeInTheDocument();
  });
});
