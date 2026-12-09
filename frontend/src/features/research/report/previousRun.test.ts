import { describe, expect, it } from 'vitest';
import { msFailed, msReviewRunV3, msRunning, msftInformationalRunV3 } from '../../../test/fixtures';
import type { ResearchRun } from '../../../types/research';
import { previousRun } from './previousRun';

const at = (run: ResearchRun, id: string, asOf: string, createdAt = asOf): ResearchRun => ({
  ...run,
  run_id: id,
  as_of: asOf,
  created_at: createdAt,
});

const current = msReviewRunV3; // as of 2026-11-27, created 2026-11-29
const older = at(msReviewRunV3, 'older', '2026-11-20T18:00:00Z');
const newerOlder = at(msReviewRunV3, 'newer-older', '2026-11-25T18:00:00Z');

describe('previousRun', () => {
  it('is null with no history', () => {
    expect(previousRun(current, [])).toBeNull();
  });

  it('finds the one earlier run of the same symbol', () => {
    expect(previousRun(current, [current, older])?.run_id).toBe('older');
  });

  it('picks the newest of several earlier runs', () => {
    expect(previousRun(current, [older, newerOlder, current])?.run_id).toBe('newer-older');
  });

  it('breaks an as_of tie on created time', () => {
    const sameDayEarlier = at(current, 'same-day', current.as_of!, '2026-11-28T10:00:00Z');
    expect(previousRun(current, [older, sameDayEarlier])?.run_id).toBe('same-day');
  });

  it('ignores a different symbol', () => {
    expect(previousRun(current, [at(msftInformationalRunV3, 'msft', '2026-11-20T18:00:00Z')])).toBeNull();
  });

  it('ignores the same run', () => {
    expect(previousRun(current, [current])).toBeNull();
  });

  it('ignores a later run', () => {
    expect(previousRun(current, [at(current, 'later', '2026-12-01T18:00:00Z')])).toBeNull();
  });

  it('ignores earlier runs that did not complete with metrics', () => {
    const history = [
      at(msRunning, 'running', '2026-11-20T18:00:00Z'),
      at(msFailed, 'failed', '2026-11-21T18:00:00Z'),
    ];
    expect(previousRun(current, history)).toBeNull();
  });
});
