import type { EvidenceSource, SourceType } from '../../../types/research';

export const finite = (v: number | null | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v);

/** An instant's UTC calendar date, the calendar session dates use; '' when unparsable. */
const utcDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
};

/** Each value against the first session's close; a missing close stays null, and with no first close all are. */
export function rebase(values: readonly (number | null)[]): (number | null)[] {
  const base = values[0];
  return values.map((v) => (finite(v) && base ? v / base - 1 : null));
}

/** The largest peak-to-trough fall in the window, as the run's max_drawdown_20 measures it. */
export function maxDrawdown(closes: readonly number[]) {
  let peak = 0;
  let best = { value: 0, peak: 0, trough: 0 };
  closes.forEach((c, i) => {
    if (c > closes[peak]) peak = i;
    const d = c / closes[peak] - 1;
    if (d < best.value) best = { value: d, peak, trough: i };
  });
  return best.value < 0 ? best : null;
}

/** The first session on or after an instant's UTC date (a holiday maps forward); -1 outside the window. */
export function sessionIndex(dates: readonly string[], iso: string): number {
  const d = utcDate(iso);
  if (!d || d < dates[0] || d > dates[dates.length - 1]) return -1;
  return dates.findIndex((s) => s >= d);
}

/** The sessions the news coverage window touches, clamped to the price window; null when disjoint. */
export function coverageSpan(
  dates: readonly string[],
  start: string | null | undefined,
  end: string | null | undefined,
): [number, number] | null {
  const s = start ? utcDate(start) : '';
  const e = end ? utcDate(end) : '';
  if (!s || !e || e < dates[0] || s > dates[dates.length - 1]) return null;
  const from = dates.findIndex((d) => d >= s);
  const to = dates.findLastIndex((d) => d <= e);
  return from <= to ? [from, to] : null;
}

export interface MarkerGroup {
  index: number;
  type: SourceType;
  items: EvidenceSource[];
}

/** One marker per (session, type), in the run's source order; items outside the window get none. */
export function markerGroups(sources: readonly EvidenceSource[], dates: readonly string[]): MarkerGroup[] {
  const groups = new Map<string, MarkerGroup>();
  for (const s of sources) {
    const index = s.event_time ? sessionIndex(dates, s.event_time) : -1;
    if (index < 0) continue;
    const key = `${index}|${s.source_type}`;
    const group = groups.get(key) ?? { index, type: s.source_type, items: [] };
    group.items.push(s);
    groups.set(key, group);
  }
  return [...groups.values()];
}
