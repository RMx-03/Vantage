import { formatUtcDate } from '../../dateFormatters';
import InterpretationBody from '../InterpretationBody';
import MetricsTable from '../MetricsTable';
import PriceWindowPanel from '../PriceWindowPanel';
import ReasonsList from '../ReasonsList';
import ReportPanel from '../ReportPanel';
import ReportTabs from '../ReportTabs';
import SourcesList from '../SourcesList';
import { resolveTab } from '../useReportSelection';
import { whyTitle } from '../whyTitle';
import type { LayoutProps } from './types';

const TABS = ['why', 'ai'];

/**
 * Mode B: four equal panels (chart | Why and AI tabs, over metrics | sources). The metrics split
 * into two narrow tables, Price and Relative beside the rest. Sources has its own quadrant.
 */
export default function QuadrantsLayout({ run, previous, selection: s }: LayoutProps) {
  const sel = s.selection;
  const tab = resolveTab(sel.tab, TABS);
  // Evidence asks for the Sources tab, which B lacks; stay on the tab in view, as Sources is beside it.
  const selectEvidence: typeof s.selectEvidence = (id, facts) => {
    s.selectEvidence(id, facts);
    s.setTab(tab);
  };
  const table = (groups: Parameters<typeof MetricsTable>[0]['groups']) => (
    <div className="min-w-0 bg-surface-container-low">
      <MetricsTable
        run={run}
        previous={previous}
        selectedReason={sel.reason}
        onSelectReason={s.selectReason}
        narrow
        groups={groups}
      />
    </div>
  );
  return (
    // Equal rows, with the Workstation's chart floor so a 700 px screen still draws a readable chart.
    <div data-report-fit className="flex-1 min-h-0 grid grid-cols-12 grid-rows-[minmax(248px,1fr)_minmax(0,1fr)] gap-3">
      <div className="col-span-7 min-h-0 flex [&>section]:flex-1">
        <PriceWindowPanel run={run} selectedEvidence={sel.evidence} onSelectEvidence={selectEvidence} fit />
      </div>
      <div className="col-span-5 min-h-0 flex">
        <ReportTabs
          label="Reasons and interpretation"
          active={tab}
          onChange={s.setTab}
          fit
          className="flex-1"
          tabs={[
            {
              id: 'why',
              label: whyTitle(run),
              icon: 'help',
              content: (
                <ReasonsList
                  run={run}
                  selectedReason={sel.reason}
                  onSelectReason={s.selectReason}
                  onSetFilter={s.setFilter}
                />
              ),
            },
            {
              id: 'ai',
              label: 'AI',
              icon: 'smart_toy',
              content: <InterpretationBody run={run} selectedEvidence={sel.evidence} onSelectEvidence={selectEvidence} />,
            },
          ]}
        />
      </div>
      <div className="col-span-7 min-h-0 flex">
        <ReportPanel
          title="Metrics"
          icon="analytics"
          aux={`${run.versions.metrics} · ${previous ? `Δ vs ${formatUtcDate(previous.as_of ?? previous.created_at)}` : 'no earlier run'}`}
          fit
          className="flex-1"
          bodyClassName="p-0"
        >
          <div className="grid grid-cols-2 gap-px bg-outline-variant/30">
            {table(['price', 'relative'])}
            {table(['fundamentals', 'macro', 'evidence', 'other'])}
          </div>
        </ReportPanel>
      </div>
      <div className="col-span-5 min-h-0 flex">
        <ReportPanel
          title="Sources"
          icon="link"
          aux={`${run.sources.length} ${run.sources.length === 1 ? 'item' : 'items'}`}
          fit
          className="flex-1"
        >
          <SourcesList run={run} filter={sel.filter} selectedEvidence={sel.evidence} onSetFilter={s.setFilter} />
        </ReportPanel>
      </div>
    </div>
  );
}
