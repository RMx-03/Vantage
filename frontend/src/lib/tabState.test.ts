import { describe, expect, it } from 'vitest';
import { EMPTY_FORM } from '../features/workbench/specBuilder';
import { readSession, writeSession } from './sessionState';
import {
  CREATED_RUNS,
  LAST_RESEARCH_PATH,
  SESSION_REPORT_MODE,
  WORKBENCH_DRAFT,
  forgetLastRun,
  hasWorkbenchDraft,
  startFresh,
} from './tabState';

const ME = 'owner-1';

function seed(owner: string) {
  writeSession(LAST_RESEARCH_PATH, owner, '/app/research/r1?tab=sources');
  writeSession(CREATED_RUNS, owner, ['r1']);
  writeSession(SESSION_REPORT_MODE, owner, 'B');
  writeSession(WORKBENCH_DRAFT, owner, { ...EMPTY_FORM, question: 'Half' });
}

describe('tabState', () => {
  it('forgetLastRun drops only the open run', () => {
    seed(ME);
    forgetLastRun(ME);
    expect(readSession(LAST_RESEARCH_PATH, ME)).toBeUndefined();
    expect(readSession(SESSION_REPORT_MODE, ME)).toBe('B');
    expect(readSession(WORKBENCH_DRAFT, ME)).toBeDefined();
  });

  it('startFresh forgets the run, the mode and the draft, and keeps the created runs', () => {
    seed(ME);
    startFresh(ME);
    expect(readSession(LAST_RESEARCH_PATH, ME)).toBeUndefined();
    expect(readSession(SESSION_REPORT_MODE, ME)).toBeUndefined();
    expect(readSession(WORKBENCH_DRAFT, ME)).toBeUndefined();
    expect(readSession(CREATED_RUNS, ME)).toEqual(['r1']);
  });

  it('leaves another owner alone', () => {
    seed('owner-2');
    startFresh(ME);
    forgetLastRun(ME);
    expect(readSession(LAST_RESEARCH_PATH, 'owner-2')).toBe('/app/research/r1?tab=sources');
    expect(readSession(WORKBENCH_DRAFT, 'owner-2')).toBeDefined();
  });

  it('counts a draft only when it differs from the empty form', () => {
    expect(hasWorkbenchDraft(ME)).toBe(false);
    writeSession(WORKBENCH_DRAFT, ME, { ...EMPTY_FORM });
    expect(hasWorkbenchDraft(ME)).toBe(false);
    writeSession(WORKBENCH_DRAFT, ME, { ...EMPTY_FORM, symbols: 'AAPL' });
    expect(hasWorkbenchDraft(ME)).toBe(true);
    expect(hasWorkbenchDraft('owner-2')).toBe(false);
  });
});
