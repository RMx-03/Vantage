import type { ReasonSeverity } from '../../types/research';

const STYLE: Record<ReasonSeverity, { className: string; icon: string }> = {
  info: { className: 'border-sev-info/40 bg-sev-info/10 text-sev-info', icon: 'info' },
  warning: { className: 'border-sev-warn/40 bg-sev-warn/10 text-sev-warn', icon: 'warning' },
  blocking: { className: 'border-sev-block/50 bg-sev-block/10 text-sev-block', icon: 'block' },
};

/** Severity as icon, word and colour together. */
export default function SeverityBadge({ severity }: { severity: ReasonSeverity }) {
  const { className, icon } = STYLE[severity];
  return (
    <span
      data-severity={severity}
      className={`inline-flex items-center gap-1 border px-1.5 py-0.5 font-label text-[10px] uppercase tracking-widest ${className}`}
    >
      <span aria-hidden="true" className="material-symbols-outlined text-[12px] leading-none">
        {icon}
      </span>
      <span>{severity}</span>
    </span>
  );
}
