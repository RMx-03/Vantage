import { useState } from 'react';
import { readDisplayPreferences } from '../../../lib/displayPreferences';
import type { ReportMode, ResearchRun } from '../../../types/research';
import RunningPanel from '../RunningPanel';
import ReceiptDrawer from './ReceiptDrawer';
import ReportHeaderStrip from './ReportHeaderStrip';
import StackedLayout from './layouts/StackedLayout';
import WorkstationLayout from './layouts/WorkstationLayout';
import { previousRun } from './previousRun';
import { useFitsViewport } from './useFitsViewport';
import { useReportSelection } from './useReportSelection';

/**
 * The flagged research report: header strip, then the panels in a layout. Selection and the
 * Receipt drawer live here, above the layout, so a mode switch (or a resize) keeps them.
 */
export default function ResearchReport({
  run,
  history,
  historical,
  exhausted,
  onCheckAgain,
  mode,
}: {
  run: ResearchRun;
  /** The workspace's already-loaded history; "Δ prev" reads it and makes no request. */
  history: readonly ResearchRun[];
  historical: boolean;
  exhausted: boolean;
  onCheckAgain: () => void;
  /** Overrides the saved preference for this session; it is never written back. */
  mode?: ReportMode;
}) {
  const selection = useReportSelection();
  const [receiptOpen, setReceiptOpen] = useState(false);
  const fits = useFitsViewport();
  // Read, never stored: ResearchReport remounts per run, so a session choice lives above it.
  const effectiveMode = fits ? (mode ?? readDisplayPreferences().mode) : 'D';
  // shortcut: B and C render the Workstation until PR 6 adds their layouts.
  const Layout = effectiveMode === 'D' ? StackedLayout : WorkstationLayout;

  return (
    <>
      <ReportHeaderStrip run={run} historical={historical} onOpenReceipt={() => setReceiptOpen(true)} />
      {run.workflow_status === 'running' ? (
        <RunningPanel run={run} exhausted={exhausted} onCheckAgain={onCheckAgain} />
      ) : (
        // A failed run's failure box is inside the header strip; it has no panels to show.
        run.workflow_status !== 'failed' && (
          <Layout run={run} previous={previousRun(run, history)} selection={selection} />
        )
      )}
      <ReceiptDrawer run={run} open={receiptOpen} onClose={() => setReceiptOpen(false)} />
    </>
  );
}
