import { formatUtcDate } from '../../dateFormatters';
import InterpretationBody from '../InterpretationBody';
import MetricsTable from '../MetricsTable';
import ReasonsList from '../ReasonsList';
import ReportPanel from '../ReportPanel';
import ReportTabs from '../ReportTabs';
import SourcesList from '../SourcesList';
import { useWideViewport } from '../useFitsViewport';
import type { LayoutProps } from './types';

/**
 * Mode A: reasons | metrics | interpretation and sources tabs, on one screen (5/4/3 columns).
 * `data-report-fit` lets the page shell around it give the report the full height.
 */
export default function WorkstationLayout({ run, previous, selection: s }: LayoutProps) {
  const sel = s.selection;
  const wide = useWideViewport();
  return (
    <div data-report-fit className="flex-1 min-h-0 grid grid-cols-12 gap-3">
      {/* PR 5 puts the price window above the reasons in this column. */}
      <div className="col-span-5 min-h-0 flex">
        <ReportPanel title="Why this result?" icon="help" aux={run.versions.policy} fit className="flex-1">
          <ReasonsList
            run={run}
            selectedReason={sel.reason}
            onSelectReason={s.selectReason}
            onSetFilter={s.setFilter}
          />
        </ReportPanel>
      </div>
      <div className="col-span-4 min-h-0 flex">
        <ReportPanel
          title="Metrics"
          icon="analytics"
          aux={`${run.versions.metrics} · ${previous ? `Δ vs ${formatUtcDate(previous.as_of ?? previous.created_at)}` : 'no earlier run'}`}
          fit
          className="flex-1"
          bodyClassName="p-0"
        >
          <MetricsTable
            run={run}
            previous={previous}
            selectedReason={sel.reason}
            onSelectReason={s.selectReason}
            narrow={!wide}
          />
        </ReportPanel>
      </div>
      <div className="col-span-3 min-h-0 flex">
        <ReportTabs
          label="Interpretation and sources"
          active={sel.tab}
          onChange={s.setTab}
          fit
          className="flex-1"
          tabs={[
            {
              id: 'ai',
              label: 'AI',
              icon: 'smart_toy',
              content: (
                <InterpretationBody run={run} selectedEvidence={sel.evidence} onSelectEvidence={s.selectEvidence} />
              ),
            },
            {
              id: 'sources',
              label: `Sources ${run.sources.length}`,
              icon: 'link',
              content: (
                <SourcesList run={run} filter={sel.filter} selectedEvidence={sel.evidence} onSetFilter={s.setFilter} />
              ),
            },
          ]}
        />
      </div>
    </div>
  );
}
