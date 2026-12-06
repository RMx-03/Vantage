/** A signed number: arrow, sign and direction colour, so colour is never the only cue. */
export default function SignedValue({
  value,
  formatted,
}: {
  value: number | null;
  formatted: string | null;
}) {
  if (value === null || formatted === null || Number.isNaN(value)) {
    return <span className="text-outline">Unavailable</span>;
  }
  if (value === 0) return <span>{formatted}</span>;
  const magnitude = formatted.replace(/^[-−+]/, '');
  return value > 0 ? (
    <span className="text-pos">
      <span aria-hidden="true">▲</span> +{magnitude}
    </span>
  ) : (
    <span className="text-neg">
      <span aria-hidden="true">▼</span> −{magnitude}
    </span>
  );
}
