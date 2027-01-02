/** The V and Q symbol: the V's right stroke is also the Q's left side. Takes the text colour. */
export function LogoMark({ className = '' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 72 50" fill="currentColor" className={`shrink-0 ${className}`}>
      <path
        fillRule="evenodd"
        d="M0 0h10l13 26L36 0h36L56 32l9 18H55l-5-10H20ZM42.1 9 30.6 32H46l-4-8h8l7.5-15Z"
      />
    </svg>
  );
}

/** Symbol and name, sized by font size. The symbol matches the capitals and its tail hangs below the line. */
export default function Logo({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-baseline gap-[0.35em] font-headline font-bold tracking-tight ${className}`}>
      <LogoMark className="h-[0.91em] translate-y-1/5" />
      Vantage
    </span>
  );
}
