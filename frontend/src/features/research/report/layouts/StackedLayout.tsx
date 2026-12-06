import { useRef } from 'react';
import type { ResearchRun } from '../../../../types/research';
import { formatUtcDate } from '../../dateFormatters';
import InterpretationBody from '../InterpretationBody';
import MetricsTable from '../MetricsTable';
import ReasonsList from '../ReasonsList';
import ReportPanel from '../ReportPanel';
import SourcesList from '../SourcesList';
import type { useReportSelection } from '../useReportSelection';

export interface LayoutProps {
  run: ResearchRun;
  previous: ResearchRun | null;
  selection: ReturnType<typeof useReportSelection>;
}

/** Mode D: the panels one after another; the page scrolls inside `main` like today's report. */
export default function StackedLayout({ run, previous, selection: s }: LayoutProps) {
  const sel = s.selection;
  const sourcesRef = useRef<HTMLDivElement>(null);
  // Sources sits below the fold in this mode; a reason's "linked sources" must show its effect.
  const setFilter = (f: string) => {
    s.setFilter(f);
    if (f.startsWith('reason:')) sourcesRef.current?.scrollIntoView?.({ block: 'start' });
  };
  return (
    <div className="flex flex-col gap-3">
      <ReportPanel title="Why this result?" icon="help" aux={run.versions.policy}>
        <ReasonsList
          run={run}
          selectedReason={sel.reason}
          onSelectReason={s.selectReason}
          onSetFilter={setFilter}
        />
      </ReportPanel>
      <ReportPanel
        title="Metrics"
        icon="analytics"
        aux={`${run.versions.metrics} · ${previous ? `Δ vs ${formatUtcDate(previous.as_of ?? previous.created_at)}` : 'no earlier run'}`}
      >
        <MetricsTable run={run} previous={previous} selectedReason={sel.reason} onSelectReason={s.selectReason} />
      </ReportPanel>
      <ReportPanel title="AI interpretation" icon="smart_toy" aux={run.model_info?.model}>
        <InterpretationBody run={run} selectedEvidence={sel.evidence} onSelectEvidence={s.selectEvidence} />
      </ReportPanel>
      <div ref={sourcesRef} className="flex flex-col">
        <ReportPanel
          title="Sources"
          icon="link"
          aux={`${run.sources.length} ${run.sources.length === 1 ? 'item' : 'items'}`}
        >
          <SourcesList run={run} filter={sel.filter} selectedEvidence={sel.evidence} onSetFilter={s.setFilter} />
        </ReportPanel>
      </div>
    </div>
  );
}
