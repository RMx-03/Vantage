import { useEffect, useRef } from 'react';
import type { EvidenceSource, ResearchRun } from '../../../types/research';
import { formatUtcDate } from '../dateFormatters';
import { evidenceFacts, evidenceTime, evidenceType, safeHref } from './evidence';
import { matchesFilter } from './useReportSelection';

const FILTERS: [filter: string, label: string][] = [
  ['all', 'All'],
  ['cited', 'Cited'],
  ['news', 'News'],
  ['filing', 'Filings'],
  ['insider_transaction', 'Form 4'],
];

function facts(s: EvidenceSource): string[] {
  const d = s.details ?? {};
  return [
    d.form_type ? (d.form_type === '4' ? 'Form 4' : d.form_type) : null,
    d.item_codes?.length ? `Items ${d.item_codes.join(', ')}` : null,
    d.transaction_code ? `Code ${d.transaction_code}` : null,
    d.direction ?? null,
    d.parse_state === 'unparsed' ? 'Details not parsed' : null,
    d.company_specific === false ? 'Market / other names' : null,
  ].filter((x): x is string => x !== null);
}

/** The run's evidence with type filters; the selected item is marked and scrolled into view. */
export default function SourcesList({
  run,
  filter,
  selectedEvidence,
  onSetFilter,
}: {
  run: ResearchRun;
  /** 'all' | 'cited' | a source_type | 'reason:<CODE>' (see useReportSelection) */
  filter: string;
  selectedEvidence: string | null;
  onSetFilter: (filter: string) => void;
}) {
  const selectedRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const item = selectedRef.current;
    item?.scrollIntoView?.({ block: 'nearest' });
    // A tab switch unmounts the citation that was pressed; give the keyboard a place to land.
    if (item && (document.activeElement === document.body || !document.activeElement)) {
      item.focus({ preventScroll: true });
    }
  }, [selectedEvidence]);

  if (run.sources.length === 0) {
    return <p className="text-sm text-outline">No external evidence sources attached to this run.</p>;
  }

  const items = run.sources.map((s, i) => ({ s, n: i + 1, f: evidenceFacts(run, s) }));
  const count = (f: string) => items.filter((x) => matchesFilter(f, x.f)).length;
  const shown = items.filter((x) => matchesFilter(filter, x.f));
  const reasonCode = filter.startsWith('reason:') ? filter.slice(7) : null;
  const windowStart = run.snapshot?.window_start?.slice(0, 10);
  const snapshot = run.snapshot;
  // The first item older than the price window gets a divider (filings and Form 4s look back further).
  const firstOlder = windowStart
    ? shown.find((x) => x.s.event_time && x.s.event_time.slice(0, 10) < windowStart)?.s.evidence_id
    : undefined;

  return (
    <div>
      <div className="sticky -top-3 -mt-3 pt-3 pb-2 z-10 bg-surface-container-low">
        <div className="flex flex-wrap gap-1">
          {FILTERS.map(([f, label]) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => onSetFilter(f)}
              className={`px-1.5 py-0.5 border font-label text-[9px] uppercase tracking-widest ${filter === f ? 'border-outline bg-surface-container-highest text-on-surface' : 'border-outline-variant/40 text-outline'}`}
            >
              {label} {count(f)}
            </button>
          ))}
        </div>
        {reasonCode && (
          <div className="mt-1 font-label text-[10px] text-sev-warn">
            Showing evidence for {reasonCode} ·{' '}
            <button type="button" className="underline" onClick={() => onSetFilter('all')}>
              Clear
            </button>
          </div>
        )}
        {snapshot && (
          <div className="mt-1 font-label text-[10px] text-outline">
            News coverage {formatUtcDate(snapshot.news_coverage_start ?? '')} –{' '}
            {formatUtcDate(snapshot.news_coverage_end ?? '')} · {snapshot.news_provider}
          </div>
        )}
      </div>

      {shown.length === 0 ? (
        <p className="text-sm text-outline">No sources in this filter.</p>
      ) : (
        <ul className="space-y-1.5">
          {shown.map(({ s, n, f }) => {
            const t = evidenceType(s.source_type);
            const href = safeHref(s.url);
            const selected = selectedEvidence === s.evidence_id;
            const details = facts(s);
            return [
              s.evidence_id === firstOlder && (
                <li key="divider" className="pt-1 font-label text-[9px] uppercase tracking-widest text-outline">
                  Before price window
                </li>
              ),
              <li
                key={s.evidence_id}
                ref={selected ? selectedRef : undefined}
                tabIndex={selected ? -1 : undefined}
                data-evidence-id={s.evidence_id}
                aria-current={selected || undefined}
                className={`border px-2 py-1.5 ${selected ? 'border-l-2 border-outline bg-surface-container-highest' : 'border-outline-variant/25'}`}
              >
                <div className="flex flex-wrap items-center gap-x-1.5 font-label text-[10px] text-outline min-w-0">
                  <span aria-hidden="true" className={`material-symbols-outlined text-[13px] ${t.colour}`}>
                    {t.icon}
                  </span>
                  <span className={t.colour}>{t.label}</span>
                  <span>#{n}</span>
                  <span className="whitespace-nowrap">{evidenceTime(s.event_time)}</span>
                  <span className="truncate">{s.publisher || s.provider}</span>
                  {f.cited && (
                    <span className="ml-auto shrink-0 border border-outline-variant px-1 text-on-surface">AI cited</span>
                  )}
                </div>
                {href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-primary hover:underline"
                  >
                    {s.title}
                  </a>
                ) : (
                  <span className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-on-surface-variant">{s.title}</span>
                )}
                {details.length > 0 && (
                  <div className="mt-0.5 font-label text-[10px] text-on-surface-variant">{details.join(' · ')}</div>
                )}
              </li>,
            ];
          })}
        </ul>
      )}
    </div>
  );
}
