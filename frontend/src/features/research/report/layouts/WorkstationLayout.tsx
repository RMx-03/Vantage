import { formatUtcDate } from '../../dateFormatters';
import InterpretationBody from '../InterpretationBody';
import MetricsTable from '../MetricsTable';
import PriceWindowPanel from '../PriceWindowPanel';
import ReasonsList from '../ReasonsList';
import ReportPanel from '../ReportPanel';
import ReportTabs from '../ReportTabs';
import SourcesList from '../SourcesList';
import { useWideViewport } from '../useFitsViewport';
import { whyTitle } from '../whyTitle';
import type { LayoutProps } from './types';

/**
 * Mode A: chart over reasons | metrics | interpretation and sources tabs, on one screen (5/4/3 columns).
 * `data-report-fit` lets the page shell around it give the report the full height.
 */
export default function WorkstationLayout({ run, previous, selection: s }: LayoutProps) {
  const sel = s.selection;
  const wide = useWideViewport();
  return (
    <div data-report-fit className="flex-1 min-h-0 grid grid-cols-12 gap-3">
      {/* The mockup's 3:2 split, with a floor so a 700 px screen still draws a readable chart; reasons scroll. */}
      <div className="col-span-5 min-h-0 grid grid-rows-[minmax(248px,3fr)_minmax(0,2fr)] gap-3">
        <PriceWindowPanel run={run} selectedEvidence={sel.evidence} onSelectEvidence={s.selectEvidence} fit />
        <ReportPanel title={whyTitle(run)} icon="help" aux={run.versions.policy} fit>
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
