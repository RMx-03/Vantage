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
/** A run started on a blank search the user left before it landed: { key of that entry, path }. */
export const BLANK_ENTRY_RUN = 'blank-entry-run';

/** Forget the open run, so /app/research shows the blank search. */
export function forgetLastRun(ownerId: string | null): void {
  if (readSession(LAST_RESEARCH_PATH, ownerId) !== undefined) writeSession(LAST_RESEARCH_PATH, ownerId, undefined);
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
