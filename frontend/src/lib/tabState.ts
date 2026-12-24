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
/** The filter over the research home's company list. */
export const COMPANY_FILTER = 'company-filter';

/** Where the company list was left. In memory only, since it changes with every scroll. */
interface CompanyListPlace {
  ownerId: string | null;
  filter: string;
  top: number;
  rows: number;
}
let companyListPlace: CompanyListPlace | null = null;
export const readCompanyListPlace = () => companyListPlace;
export const keepCompanyListPlace = (place: CompanyListPlace | null) => {
  companyListPlace = place;
};

/** Forget the open run, so /app/research shows the blank search. */
export function forgetLastRun(ownerId: string | null): void {
  if (readSession(LAST_RESEARCH_PATH, ownerId) !== undefined) writeSession(LAST_RESEARCH_PATH, ownerId, undefined);
}

/**
 * Forget the open run, the report mode, the Workbench draft, and the company list's
 * filter and place. Created runs stay: they only
 * keep the user's own runs from reading as "Historical".
 */
export function startFresh(ownerId: string | null): void {
  keepCompanyListPlace(null);
  for (const key of [LAST_RESEARCH_PATH, SESSION_REPORT_MODE, WORKBENCH_DRAFT, COMPANY_FILTER]) {
    // writeSession removes whatever owner wrote the key, so check it is this owner's first.
    if (readSession(key, ownerId) !== undefined) writeSession(key, ownerId, undefined);
  }
}
