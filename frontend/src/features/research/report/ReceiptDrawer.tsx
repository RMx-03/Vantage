import type { ResearchRun } from '../../../types/research';
import { ReceiptText } from 'lucide-react';
import { Drawer } from '../../../components/ui';
import SnapshotProvenancePanel from '../SnapshotProvenancePanel';
import RunDetails from '../RunDetails';

/** The run's provenance and identifiers, moved out of the report body into a drawer. */
export default function ReceiptDrawer({
  run,
  open,
  onClose,
}: {
  run: ResearchRun;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Run receipt"
      icon={<ReceiptText className="w-4 h-4 text-primary" />}
    >
      <div className="space-y-4">
        <SnapshotProvenancePanel
          snapshot={run.snapshot}
          newsSources={run.sources.filter((s) => s.source_type === 'news')}
        />
        <RunDetails run={run} />
      </div>
    </Drawer>
  );
}
