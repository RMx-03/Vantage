/** What the company page's four routes return. Dates are ISO days; a missing figure is null, never zero. */
interface Sourced {
  symbol: string;
  provider: string;
  retrieved_at: string;
}

export interface CompanyPrices extends Sourced {
  sessions: string[];
  closes: (number | null)[];
  /** Aligned to `sessions`; null on SPY's own page. */
  spy_closes: (number | null)[] | null;
}

export interface FinancialYear {
  period_end: string;
  filed: string;
  revenue: number | null;
  gross_profit: number | null;
  operating_income: number | null;
  net_income: number | null;
  diluted_eps: number | null;
  operating_cash_flow: number | null;
  capital_spending: number | null;
  total_assets: number | null;
  equity: number | null;
  cash: number | null;
}

export interface QuarterFigures {
  period_end: string;
  revenue: number | null;
  operating_income: number | null;
  net_income: number | null;
  diluted_eps: number | null;
}

export interface CompanyFinancials extends Sourced {
  status: 'available' | 'foreign_format' | 'none_reported';
  /** The newest year is older than 18 months. */
  stale: boolean;
  cash_includes_restricted: boolean;
  /** Oldest first. */
  years: FinancialYear[];
  latest_quarter: { filed: string; current: QuarterFigures; year_earlier: QuarterFigures | null } | null;
  /** The day of a report whose figures the SEC has not published as data yet. */
  newer_report_filed: string | null;
}

export interface CompanyFilings extends Sourced {
  since: string;
  items: { filed: string; form: string; item_codes: string[]; url: string }[];
}

export interface InsiderLine {
  filed: string;
  traded: string | null;
  form: string;
  person: string | null;
  other_people: number;
  role: string | null;
  code: string | null;
  direction: 'acquired' | 'disposed' | null;
  shares: number | null;
  average_price: number | null;
  value: number | null;
  planned: boolean;
  url: string;
}

export interface CompanyInsiders extends Sourced {
  since: string;
  lines: InsiderLine[];
  filings_total: number;
  filings_without_share_lines: number;
  filings_not_loaded: number;
}

export interface CompanyParts {
  prices: CompanyPrices;
  financials: CompanyFinancials;
  filings: CompanyFilings;
  insiders: CompanyInsiders;
}
