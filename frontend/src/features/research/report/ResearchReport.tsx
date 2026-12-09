import { useState } from 'react';
import type { ResearchRun } from '../../../types/research';
import RunningPanel from '../RunningPanel';
import ReceiptDrawer from './ReceiptDrawer';
import ReportHeaderStrip from './ReportHeaderStrip';
import StackedLayout from './layouts/StackedLayout';
import { previousRun } from './previousRun';
import { useReportSelection } from './useReportSelection';

/**
 * The flagged research report: header strip, then the panels in a layout. Selection and the
 * Receipt drawer live here, above the layout, so a later mode switch keeps them.
 */
export default function ResearchReport({
  run,
  history,
  historical,
  exhausted,
  onCheckAgain,
}: {
  run: ResearchRun;
  /** The workspace's already-loaded history; "Δ prev" reads it and makes no request. */
  history: readonly ResearchRun[];
  historical: boolean;
  exhausted: boolean;
  onCheckAgain: () => void;
}) {
  const selection = useReportSelection();
  const [receiptOpen, setReceiptOpen] = useState(false);

  return (
    <>
      <ReportHeaderStrip run={run} historical={historical} onOpenReceipt={() => setReceiptOpen(true)} />
      {run.workflow_status === 'running' ? (
        <RunningPanel run={run} exhausted={exhausted} onCheckAgain={onCheckAgain} />
      ) : (
        // A failed run's failure box is inside the header strip; it has no panels to show.
        run.workflow_status !== 'failed' && (
          <StackedLayout run={run} previous={previousRun(run, history)} selection={selection} />
        )
      )}
      <ReceiptDrawer run={run} open={receiptOpen} onClose={() => setReceiptOpen(false)} />
    </>
  );
}
