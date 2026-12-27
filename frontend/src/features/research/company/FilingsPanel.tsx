import { ExternalLink } from 'lucide-react';
import type { CompanyFilings } from '../../../types/company';
import { formatUtcDate } from '../dateFormatters';
import { safeHref } from '../report/evidence';
import CompanyPanel, { Foot, Note } from './CompanyPanel';
import { readFrom } from './companyFormat';
import { useCompanyPart } from './useCompanyPart';

/** The SEC's 8-K items in plain words. */
const ITEMS: Record<string, string> = {
  '1.01': 'Major agreement signed',
  '1.02': 'Major agreement ended',
  '1.03': 'Bankruptcy or receivership',
  '1.05': 'Cybersecurity incident',
  '2.01': 'Assets acquired or disposed of',
  '2.02': 'Results announced',
  '2.03': 'New debt or obligation',
  '2.04': 'Debt due earlier',
  '2.05': 'Restructuring costs',
  '2.06': 'Asset written down',
  '3.01': 'Exchange listing notice',
  '3.02': 'Unregistered shares issued',
  '3.03': 'Shareholder rights changed',
  '4.01': 'Auditor changed',
  '4.02': 'Earlier accounts not reliable',
  '5.01': 'Change of control',
  '5.02': 'Change of directors or officers',
  '5.03': 'Bylaws changed',
  '5.05': 'Code of ethics changed',
  '5.07': 'Shareholder vote results',
  '5.08': 'Director nominations',
  '7.01': 'Investor information (Reg FD)',
  '8.01': 'Other event',
};
const EXHIBITS = '9.01';

function describe({ form, item_codes }: CompanyFilings['items'][number]): string {
  const [kind, amended] = form.split('/');
  const words = kind.startsWith('10-K')
    ? 'Annual report'
    : kind.startsWith('10-Q')
      ? 'Quarterly report'
      : item_codes
          .filter((code) => code !== EXHIBITS)
          .map((code) => ITEMS[code] ?? `Item ${code}`)
          .join(' · ') || 'Exhibits only';
  return amended ? `${words} (amended)` : words;
}

/** The company's reports and announcements of the last 12 months, each linked to the SEC. */
export default function FilingsPanel({ symbol, className }: { symbol: string; className?: string }) {
  return (
    <CompanyPanel
      title="Filings"
      icon="description"
      what="filings"
      query={useCompanyPart(symbol, 'filings')}
      className={className}
      aux={({ items }) => `${items.length} in 12 months`}
    >
      {(data) => (
        <>
          {data.items.length === 0 ? (
            <Note>No 8-K, 10-Q or 10-K filings since {formatUtcDate(data.since)}.</Note>
          ) : (
            // On a wide screen it fills what the panels beside it leave, and never makes the row taller.
            <ul tabIndex={0} aria-label="Filings" className="overflow-y-auto max-xl:max-h-80 xl:flex-1 xl:basis-0 xl:min-h-48">
              {data.items.map((item) => (
                <li key={item.url} className="border-t first:border-t-0 border-outline-variant/20">
                  <a
                    href={safeHref(item.url) ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-baseline gap-3 px-3 py-2 text-[13px] text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest transition-colors"
                  >
                    <span className="w-20 shrink-0 font-label text-[11px] text-outline">{formatUtcDate(item.filed)}</span>
                    <span className="w-9 shrink-0 font-label text-[11px] font-bold text-ev-filing">{item.form.split('/')[0]}</span>
                    <span className="min-w-0">{describe(item)}</span>
                    <ExternalLink aria-hidden="true" className="ml-auto size-3.5 shrink-0 self-center text-outline" />
                    <span className="sr-only">(opens the SEC website in a new tab)</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          <Foot>{readFrom(data)} · 8-K, 10-Q and 10-K</Foot>
        </>
      )}
    </CompanyPanel>
  );
}
