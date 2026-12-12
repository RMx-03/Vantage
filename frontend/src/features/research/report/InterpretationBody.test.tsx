import { render, screen } from '@testing-library/react';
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
import InterpretationBody from './InterpretationBody';

const renderBody = (run: ResearchRun, selectedEvidence: string | null = null) => {
  const onSelectEvidence = vi.fn();
  const view = render(
    <InterpretationBody run={run} selectedEvidence={selectedEvidence} onSelectEvidence={onSelectEvidence} />,
  );
  return { ...view, onSelectEvidence };
};

const DISCLAIMER =
  'Research context only — not investment advice. Deterministic metrics and policy remain authoritative.';
const CITED_TITLE = msReviewRunV3.sources.find((s) => s.evidence_id === 'finnhub-144155984')!.title;

describe('InterpretationBody', () => {
  it('shows the sentiment chip, score scale and attribution', () => {
    const { container } = renderBody(msReviewRunV3);
    expect(screen.getByText('negative')).toBeInTheDocument();
    expect(screen.getByText('−0.40')).toBeInTheDocument();
    expect(container.querySelector('[data-score-scale]')).not.toBeNull();
    const attribution = screen.getByText(/Attribution:/);
    expect(attribution).toHaveTextContent('Attribution: company');
    expect(attribution).toHaveAttribute('title', 'Company-specific evidence explains the move.');
    // A title is hover-only; screen readers and keyboard users need the meaning as text.
    expect(attribution).toHaveTextContent('Company-specific evidence explains the move.');
    expect(screen.getByText(/Morgan Stanley experienced negative multi-session returns/)).toBeInTheDocument();
  });

  it('shows an attribution this build does not know without inventing a meaning', () => {
    const interpretation = { ...msReviewRunV3.interpretation!, attribution: 'constructor' } as never;
    renderBody({ ...msReviewRunV3, interpretation });
    const attribution = screen.getByText(/Attribution:/);
    expect(attribution).toHaveTextContent(/^Attribution: constructor$/);
    expect(attribution).not.toHaveAttribute('title');
  });

  it('lists cited evidence as titled buttons that select the source', async () => {
    const { onSelectEvidence } = renderBody(msReviewRunV3);
    expect(screen.getByText('Linked evidence (3)')).toBeInTheDocument();
    const button = screen.getByRole('button', { name: new RegExp(CITED_TITLE.slice(0, 30)) });
    expect(button).toHaveAttribute('title', CITED_TITLE);
    await userEvent.click(button);
    expect(onSelectEvidence).toHaveBeenCalledWith('finnhub-144155984', {
      sourceType: 'news',
      cited: true,
      reasonCodes: ['NEGATIVE_NEWS_SENTIMENT'],
    });
  });

  it('marks the selected evidence', () => {
    renderBody(msReviewRunV3, 'finnhub-144155984');
    expect(screen.getByRole('button', { name: new RegExp(CITED_TITLE.slice(0, 30)) })).toHaveAttribute(
      'aria-current',
      'true',
    );
  });

  it('shows a neutral zero score as a number', () => {
    renderBody(msftInformationalRunV3);
    expect(screen.getByText('neutral')).toBeInTheDocument();
    expect(screen.getByText('0.00')).toBeInTheDocument();
  });

  it('shows the abstention reason', () => {
    renderBody(msAbstained);
    expect(screen.getByText('Abstained')).toBeInTheDocument();
    expect(screen.getByText(/Cited coverage does not explain the 20-session decline/)).toBeInTheDocument();
    expect(screen.getByText(DISCLAIMER)).toBeInTheDocument();
  });

  it('says so when no interpretation was recorded', () => {
    renderBody(msInsufficient);
    expect(screen.getByText('Automated interpretation was not recorded for this run.')).toBeInTheDocument();
  });

  it('shows Unavailable for a missing score', () => {
    renderBody({
      ...msReviewRunV3,
      interpretation: { ...msReviewRunV3.interpretation!, sentiment_score: null },
    });
    expect(screen.getByText('Score: Unavailable')).toBeInTheDocument();
  });

  it('carries the disclaimer', () => {
    renderBody(msReviewRunV3);
    expect(screen.getByText(DISCLAIMER)).toBeInTheDocument();
  });

  it.each([
    ['review', msReviewRunV3],
    ['informational', msftInformationalRunV3],
    ['insufficient', msInsufficient],
    ['abstained', msAbstained],
    ['running', msRunning],
    ['failed', msFailed],
  ])('renders the %s state with research-only copy', (_, run) => {
    const { container } = renderBody(run);
    expectResearchOnlyCopy(container, run);
  });

  it('renders duplicate warnings without a duplicate-key error', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderBody({ ...msReviewRunV3, interpretation: { ...msReviewRunV3.interpretation!, warnings: ['Same.', 'Same.'] } });
    expect(screen.getAllByText('Same.')).toHaveLength(2);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
