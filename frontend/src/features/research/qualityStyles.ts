/** Badge colours for a data-quality state, shared by the metric tiles and Data quality. */
export function qualityBadgeClass(status: string): string {
  switch (status) {
    case 'sufficient':
    case 'fresh':
    case 'healthy':
      return 'border-q-fresh/40 bg-q-fresh/10 text-q-fresh';
    case 'degraded':
    case 'partial':
    case 'stale':
      return 'border-sev-warn/50 bg-sev-warn/10 text-sev-warn font-bold';
    case 'insufficient':
    case 'missing':
    case 'failed':
      return 'border-sev-block/50 bg-sev-block/10 text-sev-block';
    case 'not_run':
    case 'not_configured':
    default:
      // An absence is not a state: dashed outline, no colour.
      return 'border-dashed border-outline-variant bg-surface-container text-outline';
  }
}

/** The state in words when it is not the healthy default, so colour never carries it alone. */
export function qualityWord(status: string): string | null {
  return ['sufficient', 'fresh', 'healthy'].includes(status) ? null : status.replace(/_/g, ' ');
}
