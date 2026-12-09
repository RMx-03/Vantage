import type { ComponentProps, ReactNode } from 'react';
import ResearchReport from './ResearchReport';
import WorkspaceBar from './WorkspaceBar';

/**
 * The report-modes workspace while a run is open. It is the single lazy entry point for the
 * flagged report, so flag-off users never download its panels.
 */
export default function FlaggedReport({
  bar,
  report,
  children,
}: {
  bar: ComponentProps<typeof WorkspaceBar>;
  /** Null while the run loads or fails to load; `children` then shows that state. */
  report: ComponentProps<typeof ResearchReport> | null;
  children?: ReactNode;
}) {
  return (
    <>
      <WorkspaceBar {...bar} />
      {children}
      {report && <ResearchReport key={report.run.run_id} {...report} />}
    </>
  );
}
