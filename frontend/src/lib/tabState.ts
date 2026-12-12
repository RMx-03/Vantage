import { EMPTY_FORM } from '../features/workbench/specBuilder';
import { readSession, writeSession } from './sessionState';

/**
 * What this browser tab remembers for its owner (see sessionState), and the ways to forget it.
 * The report view and Workbench picks live in the URL, so leaving their pages forgets them.
 */
export const LAST_RESEARCH_PATH = 'last-research-path';
/** Runs created in this tab: only they read as current, every other run as "Historical". */
export const CREATED_RUNS = 'created-runs';
/** A report mode chosen in the report header, over the saved one. */
export const SESSION_REPORT_MODE = 'report-mode';
export const WORKBENCH_DRAFT = 'workbench-draft';

/** Forget the open run, so /app/research shows the blank search. */
export function forgetLastRun(ownerId: string | null): void {
  if (readSession(LAST_RESEARCH_PATH, ownerId) !== undefined) writeSession(LAST_RESEARCH_PATH, ownerId, undefined);
}

/** Whether forgetting the draft would discard input the user typed. */
export function hasWorkbenchDraft(ownerId: string | null): boolean {
  const draft = readSession<Record<string, unknown>>(WORKBENCH_DRAFT, ownerId);
  return Boolean(draft) && Object.entries(EMPTY_FORM).some(([k, v]) => (draft![k] ?? v) !== v);
}

/**
 * Forget the open run, the report mode and the Workbench draft. Created runs stay: they only
 * keep the user's own runs from reading as "Historical".
 */
export function startFresh(ownerId: string | null): void {
  for (const key of [LAST_RESEARCH_PATH, SESSION_REPORT_MODE, WORKBENCH_DRAFT]) {
    // writeSession removes whatever owner wrote the key, so check it is this owner's first.
    if (readSession(key, ownerId) !== undefined) writeSession(key, ownerId, undefined);
  }
}
