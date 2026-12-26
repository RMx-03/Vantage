/**
 * Market session dates are anchored to the US exchange calendar, so they must
 * render identically regardless of the viewer's timezone. The formatter is
 * pinned to UTC and to en-US month names; a browser locale never shifts the
 * session a run belongs to.
 */
const MARKET_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

/**
 * An unparsable or empty value renders as "Unavailable" rather than throwing,
 * because a RangeError here would blank the whole result page.
 */
export function formatUtcDate(value: string): string {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return 'Unavailable';
  return MARKET_DATE_FORMATTER.format(date);
}

const SHORT_MARKET_DATE = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
// When a run was made is the viewer's own moment, so its day and time are in their time zone.
const RUN_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const RUN_TIME = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** A valid market date without its year, for a list whose headings give the year. */
export const formatShortUtcDate = (value: string): string => SHORT_MARKET_DATE.format(new Date(value));
export const formatRunDay = (value: string): string => RUN_DAY.format(new Date(value));
export const formatRunTime = (value: string): string => RUN_TIME.format(new Date(value));
