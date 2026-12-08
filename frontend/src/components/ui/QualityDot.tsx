const FILL: Record<string, string> = {
  fresh: 'bg-q-fresh',
  healthy: 'bg-q-fresh',
  sufficient: 'bg-q-fresh',
  partial: 'bg-sev-warn',
  stale: 'bg-sev-warn',
  degraded: 'bg-sev-warn',
  missing: 'bg-sev-block',
  failed: 'bg-sev-block',
  insufficient: 'bg-sev-block',
  // Not configured or not run is an absence, not a state: an empty outline, no colour.
  not_configured: 'border border-dashed border-outline',
  not_run: 'border border-dashed border-outline',
};

/** A square quality marker; its accessible name carries the state in words. */
export default function QualityDot({ quality, label }: { quality: string; label?: string }) {
  const words = quality.replace(/_/g, ' ');
  return (
    <span
      role="img"
      aria-label={label ? `${label}: ${words}` : words}
      title={label ? `${label}: ${words}` : words}
      className={`inline-block w-1.5 h-1.5 shrink-0 ${FILL[quality] ?? 'bg-outline'}`}
    />
  );
}
