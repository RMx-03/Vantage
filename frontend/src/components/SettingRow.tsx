import type { ComponentProps, ReactNode } from 'react';

/** One setting: what it is on the left, what to do about it on the right. */
export default function SettingRow({
  title,
  description,
  children,
}: {
  title: string;
  description: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-3 py-2.5 border-t first:border-t-0 border-outline-variant/40">
      <div className="flex-1 basis-40 min-w-0">
        <h3 className="font-headline text-[13px] font-bold text-on-surface [overflow-wrap:anywhere]">{title}</h3>
        <p className="font-body text-xs text-on-surface-variant">{description}</p>
      </div>
      {children}
    </div>
  );
}

export function SettingButton({ className = '', ...props }: ComponentProps<'button'>) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex items-center gap-1.5 h-7 px-2.5 shrink-0 border border-outline-variant font-label text-[11px] uppercase tracking-widest text-on-surface-variant hover:border-outline hover:text-on-surface transition-colors disabled:opacity-50 ${className}`}
    />
  );
}
