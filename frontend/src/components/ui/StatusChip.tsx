import type { ResearchStatus } from '../../types/research';

const VARIANTS: Record<string, { label: string; className: string }> = {
  informational: {
    label: 'informational',
    className: 'border-sev-info/50 bg-sev-info/10 text-sev-info',
  },
  review: {
    label: 'review',
    className: 'border-sev-warn/50 bg-sev-warn/10 text-sev-warn font-bold',
  },
  insufficient_data: {
    label: 'insufficient data',
    className: 'border-sev-block/50 bg-sev-block/10 text-sev-block',
  },
  failed: {
    label: 'failed',
    className: 'border-sev-block/60 bg-error-container/40 text-sev-block',
  },
  unknown: {
    label: 'unknown',
    className: 'border-outline-variant bg-surface-container text-outline',
  },
};

export default function StatusChip({
  status,
  label,
  large = false,
}: {
  status: ResearchStatus | 'unknown' | null;
  label?: string;
  /** For the public page, where text is set at reading size. */
  large?: boolean;
}) {
  const variant = VARIANTS[status ?? 'unknown'] ?? VARIANTS.unknown;
  return (
    <span
      className={`inline-flex items-center border font-label uppercase tracking-widest ${
        large ? 'px-3.5 py-1.5 text-xs' : 'px-3 py-1 text-[10px]'
      } ${variant.className}`}
    >
      {label ?? variant.label}
    </span>
  );
}
