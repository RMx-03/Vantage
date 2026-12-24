import { useRef, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listCompanies } from '../../../api/companies';
import { listSymbols } from '../../../api/researchRuns';
import { msftInformationalRunV3 } from '../../../test/fixtures';
import { toSymbols } from '../../../test/symbols';
import WorkspaceBar from './WorkspaceBar';

vi.mock('../../../api/companies');
vi.mock('../../../api/researchRuns');

const run = (symbol: string) => ({ ...msftInformationalRunV3, symbol, run_id: `run-${symbol}` });

function bar({ submitting = false } = {}) {
  const spies = { onRun: vi.fn(), onOpenRun: vi.fn(), onViewHistory: vi.fn() };
  function Harness() {
    const [value, setValue] = useState('');
    const inputRef = useRef<HTMLInputElement>(null);
    return (
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <WorkspaceBar
          value={value}
          onChange={setValue}
          onSubmit={(e) => {
            e.preventDefault();
            spies.onRun(value.trim().toUpperCase());
          }}
          submitting={submitting}
          valid={/^[A-Z][A-Z0-9.]{0,9}$/.test(value.trim().toUpperCase())}
          ownerId="user-a"
          onOpenRun={spies.onOpenRun}
          inputRef={inputRef}
          onViewHistory={spies.onViewHistory}
        />
        <textarea aria-label="Notes" />
      </QueryClientProvider>
    );
  }
  render(<Harness />);
  return spies;
}
const box = () => screen.getByRole('combobox', { name: 'Ticker or company' });
/** Types once both lists have loaded, as they do on the first focus. */
async function type(text: string) {
  await userEvent.click(box());
  await vi.waitFor(() => expect(listCompanies).toHaveBeenCalled());
  await userEvent.type(box(), text);
}
const group = (name: string) =>
  within(screen.getByRole('group', { name })).getAllByRole('option').map((o) => o.firstChild!.textContent);
const highlighted = () => {
  const id = box().getAttribute('aria-activedescendant');
  return id && document.getElementById(id)!.firstChild!.textContent;
};

describe('WorkspaceBar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listSymbols).mockResolvedValue(toSymbols([run('AAPL'), run('MS')]));
    vi.mocked(listCompanies).mockResolvedValue({
      updated: '2026-12-24',
      companies: [
        ['AAPL', 'Apple Inc.', 'Nasdaq', 'Electronic Computers', 'CA', []],
        ['GOOGL', 'Alphabet Inc.', 'Nasdaq', null, null, ['GOOG']],
        ['MSFT', 'MICROSOFT CORP', 'Nasdaq', null, null, []],
        ['MS', 'MORGAN STANLEY', 'NYSE', null, null, []],
        ['SPRE', 'SPYRE THERAPEUTICS, INC.', 'Nasdaq', null, null, []],
        ['F', 'FORD MOTOR CO', 'NYSE', null, null, []],
      ],
    });
  });

  it('submits only a valid symbol', async () => {
    const { onRun } = bar();
    const button = screen.getByRole('button', { name: 'Run research' });
    expect(button).toBeDisabled();
    await type('aapl{Enter}');
    expect(button).toBeEnabled();
    expect(onRun.mock.calls).toEqual([['AAPL']]);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('disables Run research while a run is being created', async () => {
    bar({ submitting: true });
    await type('AAPL');
    expect(screen.getByRole('button', { name: 'Run research' })).toBeDisabled();
  });

  it('opens history from View History', async () => {
    const { onViewHistory } = bar();
    await userEvent.click(screen.getByRole('button', { name: 'View History' }));
    expect(onViewHistory).toHaveBeenCalledOnce();
  });

  it('suggests the user’s own symbols first, then companies, with a typed ticker on top', async () => {
    bar();
    await type('ms');
    expect(group('Open your last run')).toEqual(['MS']);
    expect(group('Choose a company to research')).toEqual(['MS', 'MSFT']);
    expect(highlighted()).toBeNull();
  });

  it('loads the lists only once the box is used', async () => {
    bar();
    expect(listCompanies).not.toHaveBeenCalled();
    expect(listSymbols).not.toHaveBeenCalled();
    await userEvent.click(box());
    expect(listCompanies).toHaveBeenCalledOnce();
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('opens a saved run from its suggestion and empties the box', async () => {
    const { onOpenRun, onRun } = bar();
    await type('app');
    await userEvent.click(within(screen.getByRole('group', { name: 'Open your last run' })).getByRole('option'));
    expect(onOpenRun).toHaveBeenCalledWith('run-AAPL');
    expect(box()).toHaveValue('');
    expect(onRun).not.toHaveBeenCalled();
  });

  it('fills the box from a company, and the next Enter runs it', async () => {
    const { onRun } = bar();
    await type('microsoft');
    await userEvent.click(screen.getByRole('option', { name: /MSFT/ }));
    expect(box()).toHaveValue('MSFT');
    expect(box()).toHaveFocus();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onRun).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    expect(onRun.mock.calls).toEqual([['MSFT']]);
  });

  it.each([
    ['ford', 'F'], // reads as a ticker, but it is a company's name
    ['ford motor', 'F'],
    ['micro', 'MSFT'], // longer than a fund's ticker
    ['aaplx', null], // nothing matches, so it runs as typed
    ['spy', null], // a fund that no company list has, though a company's name starts with it
    ['goog', null],
  ])('Enter after %j goes to %s', async (text, expected) => {
    const { onRun } = bar();
    await type(text);
    expect(highlighted()).toBe(expected);
    await userEvent.keyboard('{Enter}');
    if (expected) {
      expect(onRun).not.toHaveBeenCalled();
      expect(box()).toHaveValue(expected);
    } else expect(onRun.mock.calls).toEqual([[text.toUpperCase()]]);
  });

  it('picks a share class typed in full', async () => {
    bar();
    await type('goog');
    expect(group('Choose a company to research')).toEqual(['GOOG']);
  });

  it('moves through the suggestions with the arrow keys, and closes on Escape', async () => {
    const { onRun, onOpenRun } = bar();
    await type('ms');
    expect(box()).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Nov 27, 2026');
    await userEvent.keyboard('{ArrowUp}');
    expect(highlighted()).toBeNull();
    await userEvent.keyboard('{ArrowUp}');
    expect(highlighted()).toBe('MSFT');
    await userEvent.keyboard('{Escape}');
    expect(box()).toHaveAttribute('aria-expanded', 'false');
    expect(box()).toHaveValue('ms');
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');
    expect(onOpenRun).not.toHaveBeenCalled();
    expect(onRun).not.toHaveBeenCalled();
    expect(box()).toHaveValue('MS');
  });

  it('closes when the focus leaves', async () => {
    bar();
    await type('ms');
    await userEvent.tab();
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('still suggests the user’s own symbols when the company list is missing', async () => {
    vi.mocked(listCompanies).mockRejectedValue(new Error('offline'));
    const { onRun } = bar();
    await type('aa');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await userEvent.keyboard('{Enter}');
    expect(onRun.mock.calls).toEqual([['AA']]);
  });

  it('focuses the box on "/", except while typing or with a panel open', async () => {
    bar();
    await userEvent.keyboard('/');
    expect(box()).toHaveFocus();
    expect(box()).toHaveValue('');

    const notes = screen.getByRole('textbox', { name: 'Notes' });
    await userEvent.type(notes, 'a/b');
    expect(notes).toHaveValue('a/b');
    expect(notes).toHaveFocus();

    notes.blur();
    fireEvent.keyDown(document.body, { key: '/', ctrlKey: true });
    expect(box()).not.toHaveFocus();
    const panel = document.body.appendChild(document.createElement('div'));
    panel.setAttribute('role', 'dialog');
    fireEvent.keyDown(document.body, { key: '/' });
    expect(box()).not.toHaveFocus();
    panel.remove();
  });
});
