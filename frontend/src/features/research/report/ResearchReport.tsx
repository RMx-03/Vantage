import { useDisplayPreference } from '../../../lib/displayPreferences';
import { usePanel } from '../../../lib/usePanel';
import type { ReportMode, ResearchRun } from '../../../types/research';
import RunningPanel from '../RunningPanel';
import ReceiptDrawer from './ReceiptDrawer';
import ReportHeaderStrip from './ReportHeaderStrip';
import QuadrantsLayout from './layouts/QuadrantsLayout';
import SnapshotSheetLayout from './layouts/SnapshotSheetLayout';
import StackedLayout from './layouts/StackedLayout';
import WorkstationLayout from './layouts/WorkstationLayout';
import { previousRun } from './previousRun';
import { useFitsViewport } from './useFitsViewport';
import { useReportSelection } from './useReportSelection';

const LAYOUTS = { A: WorkstationLayout, B: QuadrantsLayout, C: SnapshotSheetLayout, D: StackedLayout };

/**
 * The flagged research report: header strip, then the panels in a layout. Selection and the
 * Receipt drawer are held here, above the layout, so a mode switch (or a resize) keeps them.
 */
export default function ResearchReport({
  run,
  history,
  historical,
  exhausted,
  onCheckAgain,
  mode,
  onModeChange,
  onRunAgain,
}: {
  run: ResearchRun;
  /** The workspace's already-loaded history; "Δ prev" reads it and makes no request. */
  history: readonly ResearchRun[];
  historical: boolean;
  exhausted: boolean;
  onCheckAgain: () => void;
  /** Overrides the saved preference for this session; it is never written back. */
  mode?: ReportMode;
  /** The header's mode buttons call this; the caller keeps the choice for the session. */
  onModeChange?: (mode: ReportMode) => void;
  onRunAgain?: () => void;
}) {
  const receipt = usePanel('receipt');
  const fits = useFitsViewport();
  // The saved mode follows Settings live; a session choice lives above, as this remounts per run.
  const savedMode = useDisplayPreference('mode');
  const effectiveMode = fits ? (mode ?? savedMode) : 'D';
  const Layout = LAYOUTS[effectiveMode];
  // Only A and C have a Sources tab for a citation to switch to.
  const selection = useReportSelection(run, effectiveMode === 'A' || effectiveMode === 'C');

  return (
    <>
      <ReportHeaderStrip
        run={run}
        historical={historical}
        onOpenReceipt={receipt.show}
        mode={effectiveMode}
        fits={fits}
        onModeChange={onModeChange}
        onRunAgain={onRunAgain}
      />
      {run.workflow_status === 'running' ? (
        <RunningPanel run={run} exhausted={exhausted} onCheckAgain={onCheckAgain} />
      ) : (
        // A failed run's failure box is inside the header strip; it has no panels to show.
        run.workflow_status !== 'failed' && (
          <Layout run={run} previous={previousRun(run, history)} selection={selection} />
        )
      )}
      <ReceiptDrawer run={run} open={receipt.open} onClose={receipt.close} />
    </>
  );
}
