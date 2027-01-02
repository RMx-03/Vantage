import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ReportStory from './ReportStory';

const IDS = ['prices', 'figures', 'ai-reading', 'checks', 'lost-price', 'receipt'];
const GAP = 600;
let scrolled = 0;

/** jsdom has no layout: put the steps 600 px apart and move them as the reader scrolls. */
function scrollToStep(id: string) {
  scrolled = IDS.indexOf(id) * GAP;
  act(() => void fireEvent.scroll(window));
}

beforeEach(() => {
  scrolled = 0;
  Element.prototype.scrollIntoView = vi.fn();
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const i = IDS.indexOf(this.id);
    return new DOMRect(0, i < 0 ? 0 : i * GAP + 100 - scrolled, 200, 100);
  });
});
afterEach(() => vi.restoreAllMocks());

const report = () => screen.getByRole('group', { name: /example report/i });
const scene = (text: RegExp) => within(report()).getByText(text).closest('[data-scene]')!;

const figures = () => within(scene(/deepest fall/i) as HTMLElement);

describe('the report story', () => {
  it('opens with the whole report, before any step', () => {
    scrolled = -GAP;
    render(<ReportStory><h1>Opening</h1></ReportStory>);
    expect(screen.getByRole('heading', { name: 'Opening' })).toBeInTheDocument();
    expect(scene(/deepest fall/i)).not.toHaveAttribute('inert');
    expect(figures().getByText('Volatility').closest('dl')).toHaveAttribute('aria-hidden', 'false');
    const links = within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('link');
    expect(links.filter((a) => a.hasAttribute('aria-current'))).toEqual([]);
    scrollToStep('prices');
    expect(figures().getByText('Volatility').closest('dl')).toHaveAttribute('aria-hidden', 'true');
  });

  it.each([
    ['figures', /deepest fall/i],
    ['ai-reading', /coverage centred on operations/i],
    ['checks', /must stay under 40%/i],
    ['receipt', /eod-metrics-v5/i],
  ])('shows the %s scene, and only that one, at its step', (id, text) => {
    render(<ReportStory />);
    scrollToStep(id);
    expect(scene(text)).not.toHaveAttribute('inert');
    expect(report().querySelectorAll('[data-scene]:not([inert])')).toHaveLength(1);
  });

  it('marks the current step in the step list, whose links reach every step', () => {
    render(<ReportStory />);
    scrollToStep('checks');
    const links = within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(IDS.map((id) => `#${id}`));
    for (const id of IDS) expect(document.getElementById(id)).toBeInTheDocument();
    expect(links.filter((a) => a.hasAttribute('aria-current'))).toEqual([links[3]]);
  });

  it('takes the price away at its step and gives it back after', async () => {
    render(<ReportStory />);
    expect(within(report()).getByText('informational')).toBeInTheDocument();
    scrollToStep('lost-price');
    expect(within(report()).getByText('insufficient data')).toBeInTheDocument();
    expect(figures().getAllByText('Unavailable')).toHaveLength(3);
    scrollToStep('receipt');
    expect(within(report()).getByText('informational')).toBeInTheDocument();
    await waitFor(() => expect(figures().getByText('21.58%')).toBeInTheDocument());
  });

  it('changes the report and says why when another input is broken', async () => {
    render(<ReportStory />);
    scrollToStep('lost-price');
    const faults = within(screen.getByRole('group', { name: 'Break an input' }));
    expect(faults.getByRole('button', { name: 'Lose one price' })).toHaveAttribute('aria-pressed', 'true');

    const drop = faults.getByRole('button', { name: 'Fall 11% in a day' });
    drop.focus();
    await userEvent.keyboard('{Enter}');

    expect(drop).toHaveAttribute('aria-pressed', 'true');
    expect(within(report()).getByText('review')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/review.*volatility is above the 40% limit/i);
    await waitFor(() => expect(figures().getByText('47.96%')).toBeInTheDocument());

    // Coming back to the step starts from its own example again.
    scrollToStep('receipt');
    scrollToStep('lost-price');
    expect(faults.getByRole('button', { name: 'Lose one price' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('goes back to the chart when an input is broken while another scene shows', async () => {
    render(<ReportStory />);
    scrollToStep('receipt');
    await userEvent.click(screen.getByRole('button', { name: 'Cut the news' }));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    scrollToStep('lost-price');
    expect(screen.getByRole('button', { name: 'Cut the news' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(report()).getByText('review')).toBeInTheDocument();
  });

  it('reads any day from the keyboard, and says when that day has no price', async () => {
    render(<ReportStory />);
    scrollToStep('lost-price');
    const chart = screen.getByRole('slider', { name: /price on each day/i });
    expect(chart).toHaveAttribute('aria-valuetext', 'Dec 31, $67.48');
    chart.focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(chart).toHaveAttribute('aria-valuetext', 'Dec 30, $66.94');
    await userEvent.keyboard('{Home}');
    expect(chart).toHaveAttribute('aria-valuetext', 'Dec 2, $61.84');
    await userEvent.keyboard('{ArrowRight>12/}');
    expect(chart).toHaveAttribute('aria-valuetext', 'Dec 18, no price');
  });

  it('links each cited phrase to its source', async () => {
    render(<ReportStory />);
    scrollToStep('ai-reading');
    const phrase = screen.getByText('a new sorting yard');
    expect(phrase).toHaveAccessibleDescription(/opens a second sorting yard/i);
  });
});
