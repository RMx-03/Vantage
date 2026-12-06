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
import SourcesList from './SourcesList';

const renderList = (run: ResearchRun, filter = 'all', selectedEvidence: string | null = null) => {
  const onSetFilter = vi.fn();
  const view = render(
    <SourcesList run={run} filter={filter} selectedEvidence={selectedEvidence} onSetFilter={onSetFilter} />,
  );
  return { ...view, onSetFilter };
};

const itemOf = (id: string) => document.querySelector(`[data-evidence-id="${id}"]`) as HTMLElement;

describe('SourcesList', () => {
  it('shows filter buttons with counts', async () => {
    const { onSetFilter } = renderList(msReviewRunV3);
    for (const name of ['All 17', 'Cited 3', 'News 10', 'Filings 2', 'Form 4 5']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'All 17' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'News 10' })).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(screen.getByRole('button', { name: 'Form 4 5' }));
    expect(onSetFilter).toHaveBeenCalledWith('insider_transaction');
  });

  it('applies the filter', () => {
    renderList(msReviewRunV3, 'news');
    expect(screen.getAllByRole('link')).toHaveLength(10);
    expect(screen.getByRole('button', { name: 'News 10' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows the type as icon and name', () => {
    renderList(msReviewRunV3);
    const item = itemOf('sec-0001628280-26-075270');
    expect(within(item).getByText('Insider filing')).toBeInTheDocument();
    expect(within(item).getByText('badge')).toHaveClass('text-ev-insider');
    expect(within(itemOf('sec-0000895421-26-000358')).getByText('SEC filing')).toBeInTheDocument();
  });

  it('badges the sources the interpretation cited', () => {
    renderList(msReviewRunV3);
    expect(screen.getAllByText('AI cited')).toHaveLength(3);
    expect(within(itemOf('alpaca-131866206')).getByText('AI cited')).toBeInTheDocument();
  });

  it('divides evidence older than the price window', () => {
    renderList(msReviewRunV3);
    const divider = screen.getByText('Before price window');
    const older = itemOf('sec-0001193125-26-400093');
    const newer = itemOf('sec-0001193125-26-442575');
    expect(divider.compareDocumentPosition(older) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(divider.compareDocumentPosition(newer) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(screen.getAllByText('Before price window')).toHaveLength(1);
  });

  it('links only through safeHref', () => {
    const run: ResearchRun = {
      ...msReviewRunV3,
      sources: [{ ...msReviewRunV3.sources[0], url: 'javascript:alert(1)', title: 'Hostile link' }],
    };
    renderList(run);
    expect(screen.getByText('Hostile link').closest('a')).toBeNull();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  it('opens links in a new tab', () => {
    renderList(msReviewRunV3);
    const link = within(itemOf('alpaca-131866206')).getByRole('link');
    expect(link).toHaveAttribute('href', msReviewRunV3.sources[2].url);
    expect(link).toHaveAttribute('rel', 'noreferrer');
  });

  it('shows only a reason linked evidence and offers to clear', async () => {
    const { onSetFilter } = renderList(msReviewRunV3, 'reason:NEGATIVE_NEWS_SENTIMENT');
    expect(screen.getAllByRole('link')).toHaveLength(3);
    expect(screen.getByText(/Showing evidence for NEGATIVE_NEWS_SENTIMENT/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { pressed: true })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onSetFilter).toHaveBeenCalledWith('all');
  });

  it('marks the selected evidence', () => {
    renderList(msReviewRunV3, 'all', 'finnhub-144155984');
    expect(itemOf('finnhub-144155984')).toHaveAttribute('aria-current', 'true');
    expect(itemOf('alpaca-131866206')).not.toHaveAttribute('aria-current');
  });

  it('says so when a filter matches nothing', () => {
    renderList(msftInformationalRunV3, 'reason:NOT_A_REASON');
    expect(screen.getByText('No sources in this filter.')).toBeInTheDocument();
  });

  it('says so when the run has no sources', () => {
    renderList(msFailed);
    expect(screen.getByText('No external evidence sources attached to this run.')).toBeInTheDocument();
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
});
