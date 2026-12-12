import type { ResearchRun } from '../../../types/research';
import { evidenceFacts, evidenceTime, evidenceType } from './evidence';
import type { EvidenceFacts } from './useReportSelection';

const ATTRIBUTION_MEANINGS: Record<string, string> = {
  market: 'The move tracked the broad market.',
  sector: 'The move tracked the sector more than the broad market.',
  company: 'Company-specific evidence explains the move.',
  mixed: 'Both company evidence and market or sector movement are involved.',
  unclear: 'The evidence does not support an attribution.',
};

const SENTIMENT: Record<string, string> = {
  positive: 'border-pos/50 bg-pos/10 text-pos',
  negative: 'border-neg/50 bg-neg/10 text-neg',
  mixed: 'border-sev-warn/50 bg-sev-warn/10 text-sev-warn',
  neutral: 'border-outline-variant bg-surface-container-highest text-on-surface-variant',
  unavailable: 'border-outline-variant/40 text-outline',
};

const MICRO = 'font-label text-[9px] uppercase tracking-widest text-outline';

function Disclaimer() {
  return (
    <p className="mt-2 pt-2 border-t border-outline-variant/30 text-[10px] text-outline">
      Research context only — not investment advice. Deterministic metrics and policy remain authoritative.
    </p>
  );
}

/** The model's optional, cited reading of the evidence; numbers stay with the deterministic panels. */
export default function InterpretationBody({
  run,
  selectedEvidence,
  onSelectEvidence,
}: {
  run: ResearchRun;
  selectedEvidence: string | null;
  onSelectEvidence: (id: string, facts: EvidenceFacts) => void;
}) {
  const i = run.interpretation;
  if (!i) {
    return <p className="text-sm text-outline">Automated interpretation was not recorded for this run.</p>;
  }
  if (i.abstained) {
    return (
      <div>
        <div className="border border-outline bg-surface-container-highest p-3">
          <div className="font-label text-[10px] uppercase tracking-widest font-bold mb-1">Abstained</div>
          {i.abstention_reason && <p className="text-sm text-on-surface-variant">{i.abstention_reason}</p>}
        </div>
        <Disclaimer />
      </div>
    );
  }

  const score = i.sentiment_score;
  // Widened on purpose: a newer backend may send a value this build does not know.
  const attribution: string | null | undefined = i.attribution;
  const meaning =
    attribution && Object.hasOwn(ATTRIBUTION_MEANINGS, attribution) ? ATTRIBUTION_MEANINGS[attribution] : undefined;
  const sources = new Map(run.sources.map((s, n) => [s.evidence_id, { s, n: n + 1 }]));

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`border font-label text-[10px] uppercase tracking-widest px-2 py-0.5 ${SENTIMENT[i.sentiment_label] ?? SENTIMENT.neutral}`}
        >
          {i.sentiment_label}
        </span>
        {score === null ? (
          <span className="font-label text-xs text-outline">Score: Unavailable</span>
        ) : (
          <>
            <span data-score-scale aria-hidden="true" className="relative inline-block w-20 h-1.5 bg-surface-container-highest">
              <span className="absolute -top-1 -bottom-1 w-0.5 bg-outline" style={{ left: '50%' }} />
              <span
                className={`absolute -top-1 -bottom-1 w-1.5 ${score < 0 ? 'bg-neg' : score > 0 ? 'bg-pos' : 'bg-on-surface'}`}
                style={{ left: `calc(${((Math.max(-1, Math.min(1, score)) + 1) / 2) * 100}% - 3px)` }}
              />
            </span>
            <span className="sr-only">Score on a scale from −1 to 1:</span>
            <b className="font-label text-xs tabular-nums">{score.toFixed(2).replace('-', '−')}</b>
          </>
        )}
        {attribution && (
          <span className={MICRO} title={meaning}>
            Attribution: <b className="text-on-surface">{attribution}</b>
            {meaning && <span className="sr-only">. {meaning}</span>}
          </span>
        )}
      </div>
      <p className="mt-2 text-[13px] text-on-surface-variant leading-snug">{i.summary}</p>

      <div className={`mt-2 mb-1 ${MICRO}`}>Linked evidence ({i.evidence_ids.length})</div>
      {i.evidence_ids.length === 0 ? (
        <p className="text-xs text-outline">No evidence was cited.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {i.evidence_ids.map((id) => {
            const hit = sources.get(id);
            if (!hit) {
              return (
                <li key={id} className="border border-outline-variant/30 px-1.5 py-1 font-label text-[11px] text-outline">
                  {id} (not in this run's sources)
                </li>
              );
            }
            const { s, n } = hit;
            const t = evidenceType(s.source_type);
            const selected = selectedEvidence === id;
            return (
              <li key={id}>
                <button
                  type="button"
                  title={s.title}
                  aria-current={selected || undefined}
                  onClick={() => onSelectEvidence(id, evidenceFacts(run, s))}
                  className={`w-full text-left flex items-start gap-1.5 border px-1.5 py-1 text-[11px] ${selected ? 'border-l-2 border-outline bg-surface-container-highest' : 'border-outline-variant/30 hover:border-outline-variant'}`}
                >
                  <span aria-hidden="true" className={`material-symbols-outlined text-[13px] ${t.colour}`}>
                    {t.icon}
                  </span>
                  <span className="sr-only">{t.label}</span>
                  <span className="font-label text-outline">#{n}</span>
                  <span className="text-on-surface-variant flex-1 min-w-0 truncate">{s.title}</span>
                  <span className="font-label text-outline whitespace-nowrap">{evidenceTime(s.event_time)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {i.warnings.length > 0 && (
        <ul className="mt-2 space-y-0.5">
          {i.warnings.map((w, n) => (
            <li key={`${n}-${w}`} className="text-[11px] text-on-surface-variant font-label">
              {w}
            </li>
          ))}
        </ul>
      )}
      <Disclaimer />
    </div>
  );
}
