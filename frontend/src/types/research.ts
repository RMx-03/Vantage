export type WorkflowStatus = 'running' | 'succeeded' | 'failed';
export type ResearchStatus = 'informational' | 'review' | 'insufficient_data' | 'failed';
export type OverallQuality = 'sufficient' | 'degraded' | 'insufficient';
export type ComponentQuality = 'fresh' | 'partial' | 'stale' | 'missing' | 'failed';
export type RoleQuality = ComponentQuality | 'not_configured';
export type ModelQuality = 'healthy' | 'degraded' | 'failed' | 'not_run';

export type MetricUnit = 'ratio' | 'percent' | 'usd' | 'count' | 'sessions' | 'index';
export type ReasonSeverity = 'info' | 'warning' | 'blocking';

export interface ResearchMetric {
  key: string;
  label: string;
  value: number | null;
  unit: MetricUnit;
  window_sessions: number | null;
  as_of: string;
  calculation_version: string;
  quality: ComponentQuality;
}

export interface Reason {
  code: string;
  label: string;
  severity: ReasonSeverity;
  description: string;
  metric_keys: string[];
  evidence_ids: string[];
  policy_version: string;
  threshold?: number | null;
}

/** One check behind a run's research status, as that run recorded it. */
export interface PolicyCheck {
  key: string;
  label: string;
  state: 'clear' | 'flagged' | 'not_checked';
  finding: string;
  rule: string;
  /** The run's reasons about this check; an info reason leaves it clear. */
  reason_codes: string[];
  value: number | null;
  threshold: number | null;
}

export interface DataQuality {
  overall: OverallQuality;
  prices: ComponentQuality;
  news: ComponentQuality;
  filings?: RoleQuality | null;
  fundamentals?: RoleQuality | null;
  macro?: RoleQuality | null;
  crosscheck?: RoleQuality | null;
  model: ModelQuality;
}

export type SourceType = 'news' | 'filing' | 'insider_transaction';

export interface EvidenceDetails {
  providers?: string[];
  company_specific?: boolean | null;
  form_type?: string | null;
  item_codes?: string[];
  transaction_code?: string | null;
  direction?: 'acquired' | 'disposed' | null;
  parse_state?: 'parsed' | 'unparsed' | 'not_fetched' | null;
  tagged_symbols?: string[];
}

export interface EvidenceSource {
  evidence_id: string;
  provider: string;
  publisher?: string | null;
  title: string;
  url?: string | null;
  event_time?: string | null;
  retrieved_at: string;
  content_hash?: string | null;
  source_type: SourceType;
  summary?: string | null;
  details?: EvidenceDetails | null;
}

export type SentimentLabel = 'positive' | 'mixed' | 'neutral' | 'negative' | 'unavailable';

export interface AIInterpretation {
  sentiment_label: SentimentLabel;
  sentiment_score: number | null;
  summary: string;
  evidence_ids: string[];
  warnings: string[];
  abstained: boolean;
  abstention_reason: string | null;
  attribution?: 'market' | 'sector' | 'company' | 'mixed' | 'unclear' | null;
}

export type ProviderRole =
  | 'market'
  | 'news'
  | 'filings'
  | 'fundamentals'
  | 'macro'
  | 'crosscheck';

export interface ProviderRecord {
  role: ProviderRole;
  provider: string | null;
  retrieved_at: string | null;
  quality: RoleQuality;
  error_code: string | null;
  content_hash: string | null;
}

export interface SnapshotProvenance {
  snapshot_id: string;
  content_hash: string;
  market_provider: string;
  market_content_hash: string;
  market_as_of: string;
  market_retrieved_at: string;
  window_start: string;
  window_end: string;
  news_provider: string;
  news_retrieved_at: string;
  news_coverage_start: string | null;
  news_coverage_end: string | null;
  news_quality: ComponentQuality;
  providers?: ProviderRecord[] | null;
}

export interface ModelInfo {
  provider: string;
  model: string;
  prompt_version: string;
  failure_code?: string | null;
}

export interface VersionInfo {
  response_schema: string;
  workflow: string;
  metrics: string;
  policy: string;
  code: string;
}

export interface ResearchRun {
  run_id: string;
  symbol: string;
  created_at: string;
  completed_at: string | null;
  as_of: string | null;
  workflow_status: WorkflowStatus;
  research_status: ResearchStatus | null;
  summary: string | null;
  reasons: Reason[];
  metrics: ResearchMetric[];
  data_quality: DataQuality | null;
  sources: EvidenceSource[];
  warnings: string[];
  model_info: ModelInfo | null;
  interpretation: AIInterpretation | null;
  snapshot: SnapshotProvenance | null;
  versions: VersionInfo;
  error_code?: string | null;
  error_message_safe?: string | null;
  /** The run's last stored adjusted close; absent from a server older than this field. */
  last_close?: number | null;
  /** What the research status rests on; absent from a server older than this field. */
  checks?: PolicyCheck[];
}

/** One symbol the user has researched. */
export interface ResearchSymbol {
  symbol: string;
  run_count: number;
  newest: { run_id: string; created_at: string; workflow_status: WorkflowStatus };
  /** The newest succeeded run, often `newest` itself; null when none has succeeded. */
  completed: {
    run_id: string;
    as_of: string | null;
    research_status: ResearchStatus | null;
    last_close: number | null;
    price_quality: ComponentQuality | null;
    returns: ResearchMetric[];
  } | null;
}

export interface ResearchRunPage {
  items: ResearchRun[];
  next_cursor: string | null;
}

export interface SafeError {
  code: string;
  message: string;
  run_id?: string | null;
  request_id?: string | null;
  retryable?: boolean;
}

export type ReportMode = 'A' | 'B' | 'C' | 'D';
export type DirectionTheme = 'greenred' | 'blueorange';
export interface DisplayPreferences {
  direction: DirectionTheme;
  mode: ReportMode;
}
export interface PriceWindowSession {
  date: string;
  close: number; // close = adjusted close
  volume: number;
}
export interface PriceWindow {
  run_id: string;
  symbol: string;
  adjustment_state: 'split_adjusted' | 'split_and_dividend_adjusted' | 'unadjusted';
  sessions: PriceWindowSession[];
  market: { symbol: 'SPY'; closes: (number | null)[] } | null; // aligned to sessions
  sector: { symbol: string; closes: (number | null)[] } | null; // aligned to sessions
  price_quality: ComponentQuality;
  volume_quality: ComponentQuality;
  market_status: ContextStatus; // SPY
  sector_status: ContextStatus;
  sector_symbol: string | null; // the requested ETF, set even when unavailable; null when not requested
}
/** available: at least one aligned close; unavailable: requested, none came back; not_requested: never fetched. */
export type ContextStatus = 'available' | 'unavailable' | 'not_requested';
