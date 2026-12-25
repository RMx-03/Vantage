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
/** The research home's two lists, each named as in the address that shows it at full size. */
export type HomeList = 'symbols' | 'companies';
/** Every list whose filter and place the tab remembers. */
export type TabList = HomeList | 'experiments';
export const LIST_FILTER: Record<TabList, string> = {
  symbols: 'symbol-filter',
  companies: 'company-filter',
  experiments: 'experiment-filter',
};
export const SYMBOL_SORT = 'symbol-sort';

/** Where a list was left, under the filter and order of `view`. In memory only, since it changes with every scroll. */
interface ListPlace {
  ownerId: string | null;
  view: string;
  top: number;
  rows: number;
}
const listPlaces: Record<TabList, ListPlace | null> = { symbols: null, companies: null, experiments: null };
export const readListPlace = (list: TabList) => listPlaces[list];
export const keepListPlace = (list: TabList, place: ListPlace | null) => {
  listPlaces[list] = place;
};

/** Forget the open run, so /app/research shows the blank search. */
export function forgetLastRun(ownerId: string | null): void {
  if (readSession(LAST_RESEARCH_PATH, ownerId) !== undefined) writeSession(LAST_RESEARCH_PATH, ownerId, undefined);
}

/**
 * Forget the open run, the report mode, the Workbench draft, and the filter, order and place of
 * the lists. Created runs stay: they only keep the user's own runs from reading as "Historical".
 */
export function startFresh(ownerId: string | null): void {
  for (const list of Object.keys(LIST_FILTER) as TabList[]) keepListPlace(list, null);
  const filters = Object.values(LIST_FILTER);
  for (const key of [LAST_RESEARCH_PATH, SESSION_REPORT_MODE, WORKBENCH_DRAFT, SYMBOL_SORT, ...filters]) {
    // writeSession removes whatever owner wrote the key, so check it is this owner's first.
    if (readSession(key, ownerId) !== undefined) writeSession(key, ownerId, undefined);
  }
}
