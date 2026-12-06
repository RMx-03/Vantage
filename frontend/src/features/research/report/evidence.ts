import type { EvidenceSource, ResearchRun, SourceType } from '../../../types/research';
import type { EvidenceFacts } from './useReportSelection';

/** Evidence type as words, icon and colour together, so colour is never the only cue. */
export const EVIDENCE_TYPE: Record<SourceType, { label: string; icon: string; colour: string }> = {
  news: { label: 'News', icon: 'newspaper', colour: 'text-ev-news' },
  filing: { label: 'SEC filing', icon: 'description', colour: 'text-ev-filing' },
  insider_transaction: { label: 'Insider filing', icon: 'badge', colour: 'text-ev-insider' },
};

export const evidenceType = (t: string) => EVIDENCE_TYPE[t as SourceType] ?? EVIDENCE_TYPE.news;

export function evidenceFacts(run: ResearchRun, source: EvidenceSource): EvidenceFacts {
  return {
    sourceType: source.source_type,
    cited: run.interpretation?.evidence_ids.includes(source.evidence_id) ?? false,
    reasonCodes: run.reasons.filter((r) => r.evidence_ids.includes(source.evidence_id)).map((r) => r.code),
  };
}

/** Evidence time as "Nov 27, 16:12 UTC"; session dates are UTC whatever the viewer's zone. */
const STAMP = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
export function evidenceTime(iso: string | null | undefined): string {
  const d = new Date(iso ?? '');
  return iso && !Number.isNaN(d.getTime()) ? `${STAMP.format(d)} UTC` : '';
}

/**
 * Only absolute web URLs may become an href. Rows persisted before the provider's
 * ingestion guard are replayed here, so the renderer refuses a hostile stored value.
 * (Copied from the legacy Sources panel, which phase 8 deletes.)
 */
export function safeHref(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol) ? url : null;
  } catch {
    return null;
  }
}
