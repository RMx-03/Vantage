import { describe, expect, it } from 'vitest';
import { writeSession } from '../../lib/sessionState';
import { WORKBENCH_DRAFT } from '../../lib/tabState';
import { hasWorkbenchDraft, readDraft } from './draft';
import { EMPTY_FORM } from './specBuilder';

const ME = 'owner-1';

describe('Workbench draft', () => {
  it('counts a draft only when it differs from the empty form', () => {
    expect(hasWorkbenchDraft(ME)).toBe(false);
    writeSession(WORKBENCH_DRAFT, ME, { ...EMPTY_FORM });
    expect(hasWorkbenchDraft(ME)).toBe(false);
    writeSession(WORKBENCH_DRAFT, ME, { ...EMPTY_FORM, symbols: 'AAPL' });
    expect(hasWorkbenchDraft(ME)).toBe(true);
    expect(hasWorkbenchDraft('owner-2')).toBe(false);
  });

  it('ignores values the form cannot show, as the Workbench does', () => {
    writeSession(WORKBENCH_DRAFT, ME, { ...EMPTY_FORM, template: 'old_template', lookback: '999', symbols: 42, candidates: '20,100' });
    expect(readDraft(ME)).toEqual(EMPTY_FORM);
    expect(hasWorkbenchDraft(ME)).toBe(false);
  });
});
