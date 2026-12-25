import type { Finding } from '../../types/experiments';
import ReportPanel from '../research/report/ReportPanel';

export default function FindingsPanel({
  findings,
  fit,
  className,
}: {
  findings: Finding[];
  fit?: boolean;
  className?: string;
}) {
  return (
    <ReportPanel title="Findings" aux={findings.length > 0 && findings.length} fit={fit} className={className}>
      {findings.length === 0 ? (
        <p className="text-sm text-on-surface-variant font-body">No data findings for this simulation.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {findings.map((f, i) => (
            <li
              key={`${f.code}-${f.symbol ?? ''}-${i}`}
              className="flex flex-wrap items-center justify-between gap-x-4 border-l-2 border-sev-warn bg-surface-container-high px-3 py-1.5"
            >
              <span className="text-sm text-on-surface font-body">{f.message}</span>
              <span className="font-label text-[10px] tracking-wide text-outline break-all">{f.code}</span>
            </li>
          ))}
        </ul>
      )}
    </ReportPanel>
  );
}
