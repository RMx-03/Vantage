import type { ResearchRun } from '../../../../types/research';
import type { useReportSelection } from '../useReportSelection';

/** What every report layout receives from ResearchReport, which owns the selection. */
export interface LayoutProps {
  run: ResearchRun;
  previous: ResearchRun | null;
  selection: ReturnType<typeof useReportSelection>;
}
