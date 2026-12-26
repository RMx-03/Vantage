import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { QualityDot, SeverityBadge, SignedValue } from './index';

describe('SignedValue', () => {
  it('marks a rise with an up arrow, a plus sign and the positive colour', () => {
    const { container } = render(<SignedValue value={0.0199} formatted="1.99%" />);
    expect(container).toHaveTextContent('▲ +1.99%');
    expect(container.firstElementChild).toHaveClass('text-pos');
  });

  it('marks a fall with a down arrow, a true minus sign and the negative colour', () => {
    const { container } = render(<SignedValue value={-0.0952} formatted="-9.52%" />);
    expect(container).toHaveTextContent('▼ −9.52%');
    expect(container).not.toHaveTextContent('-9.52%');
    expect(container.firstElementChild).toHaveClass('text-neg');
  });

  it('shows zero with no arrow and no direction colour', () => {
    const { container } = render(<SignedValue value={0} formatted="0.00%" />);
    expect(container).toHaveTextContent(/^0\.00%$/);
    expect(container.firstElementChild).not.toHaveClass('text-pos');
    expect(container.firstElementChild).not.toHaveClass('text-neg');
  });

  it.each([
    [-0.00001, '-0.00%'],
    [0.00001, '0.00%'],
  ])('gives %s no direction when it rounds to zero', (value, formatted) => {
    const { container } = render(<SignedValue value={value} formatted={formatted} />);
    expect(container).toHaveTextContent(/^0\.00%$/);
    expect(container.firstElementChild).not.toHaveAttribute('class');
  });

  it('says Unavailable instead of inventing a value', () => {
    render(<SignedValue value={null} formatted={null} />);
    expect(screen.getByText('Unavailable')).toBeVisible();
  });
});

describe('QualityDot', () => {
  it.each([
    ['fresh', 'bg-q-fresh'],
    ['healthy', 'bg-q-fresh'],
    ['sufficient', 'bg-q-fresh'],
    ['partial', 'bg-sev-warn'],
    ['stale', 'bg-sev-warn'],
    ['degraded', 'bg-sev-warn'],
    ['missing', 'bg-sev-block'],
    ['failed', 'bg-sev-block'],
    ['insufficient', 'bg-sev-block'],
    ['not_configured', 'border-dashed'],
    ['not_run', 'border-dashed'],
  ])('%s has its colour class and an accessible name', (quality, className) => {
    render(<QualityDot quality={quality} label="News" />);
    const dot = screen.getByRole('img', { name: `News: ${quality.replace('_', ' ')}` });
    expect(dot).toHaveClass(className);
  });

  it('falls back to a neutral dot for an unknown state rather than a healthy one', () => {
    render(<QualityDot quality="something_new" />);
    const dot = screen.getByRole('img', { name: 'something new' });
    expect(dot).toHaveClass('bg-outline');
    expect(dot).not.toHaveClass('bg-q-fresh');
  });
});

describe('SeverityBadge', () => {
  it.each([
    ['info', 'text-sev-info'],
    ['warning', 'text-sev-warn'],
    ['blocking', 'text-sev-block'],
  ] as const)('%s always shows its word, not only a colour', (severity, className) => {
    render(<SeverityBadge severity={severity} />);
    // The icon is a Material ligature whose text can equal the word; it is aria-hidden.
    const word = screen.getByText(severity, { ignore: '[aria-hidden="true"]' });
    expect(word.closest('span[data-severity]')).toHaveClass(className);
  });
});
