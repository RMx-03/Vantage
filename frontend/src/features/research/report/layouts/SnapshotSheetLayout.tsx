import { formatUtcDate } from '../../dateFormatters';
import InterpretationBody from '../InterpretationBody';
import MetricsSheet from '../MetricsSheet';
import PriceWindowPanel from '../PriceWindowPanel';
import ReasonsList from '../ReasonsList';
import ReportPanel from '../ReportPanel';
import ReportTabs from '../ReportTabs';
import SourcesList from '../SourcesList';
import type { LayoutProps } from './types';

/** Mode C: every metric in a sheet across the top, then a wide chart beside Why, AI and Sources tabs. */
export default function SnapshotSheetLayout({ run, previous, selection: s }: LayoutProps) {
  const sel = s.selection;
  return (
    <div data-report-fit className="flex-1 min-h-0 flex flex-col gap-3">
      <ReportPanel
        title="Metrics snapshot"
        icon="analytics"
        aux={`${run.versions.metrics} · ${previous ? `Δ vs ${formatUtcDate(previous.as_of ?? previous.created_at)}` : 'no earlier run'}`}
        className="shrink-0"
        bodyClassName="p-0"
      >
        <MetricsSheet run={run} previous={previous} selectedReason={sel.reason} onSelectReason={s.selectReason} />
      </ReportPanel>
      <div className="flex-1 min-h-0 grid grid-cols-12 gap-3">
        <div className="col-span-8 min-h-0 flex [&>section]:flex-1">
          <PriceWindowPanel run={run} selectedEvidence={sel.evidence} onSelectEvidence={s.selectEvidence} fit />
        </div>
        <div className="col-span-4 min-h-0 flex">
          <ReportTabs
            label="Reasons, interpretation and sources"
            active={sel.tab}
            onChange={s.setTab}
            fit
            className="flex-1"
            tabs={[
              {
                id: 'why',
                // The mockup's short name: three tabs share a third of the width.
                label: 'Why',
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
    </div>
  );
}
