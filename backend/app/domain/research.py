import math
from datetime import date, datetime
from enum import StrEnum
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

Symbol = Annotated[str, StringConstraints(pattern=r"^[A-Z][A-Z0-9.]{0,9}$")]


class WorkflowStatus(StrEnum):
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"


class ResearchStatus(StrEnum):
    INFORMATIONAL = "informational"
    REVIEW = "review"
    INSUFFICIENT_DATA = "insufficient_data"
    FAILED = "failed"


class OverallQuality(StrEnum):
    SUFFICIENT = "sufficient"
    DEGRADED = "degraded"
    INSUFFICIENT = "insufficient"


class ComponentQuality(StrEnum):
    FRESH = "fresh"
    PARTIAL = "partial"
    STALE = "stale"
    MISSING = "missing"
    FAILED = "failed"


class RoleQuality(StrEnum):
    FRESH = "fresh"
    PARTIAL = "partial"
    STALE = "stale"
    MISSING = "missing"
    FAILED = "failed"
    NOT_CONFIGURED = "not_configured"


SourceType = Literal["news", "filing", "insider_transaction"]


class ModelQuality(StrEnum):
    HEALTHY = "healthy"
    DEGRADED = "degraded"
    FAILED = "failed"
    NOT_RUN = "not_run"


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    @field_validator(
        "created_at",
        "completed_at",
        "as_of",
        "retrieved_at",
        "event_time",
        "coverage_start",
        "coverage_end",
        "market_as_of",
        "market_retrieved_at",
        "window_start",
        "window_end",
        "news_retrieved_at",
        "news_coverage_start",
        "news_coverage_end",
        check_fields=False,
    )
    @classmethod
    def require_timezone(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.tzinfo is None:
            raise ValueError("timestamp must be timezone-aware")
        return value


class ResearchRunRequest(StrictModel):
    symbol: Symbol

    @field_validator("symbol", mode="before")
    @classmethod
    def normalize_symbol(cls, value: object) -> str:
        if not isinstance(value, str):
            raise ValueError("symbol must be a string")
        return value.strip().upper()


class ResearchMetric(StrictModel):
    key: str
    label: str
    value: float | int | None
    unit: Literal["ratio", "percent", "usd", "count", "sessions", "index"]
    window_sessions: int | None
    as_of: datetime
    calculation_version: str
    quality: ComponentQuality

    @field_validator("value")
    @classmethod
    def finite_value(cls, value: float | int | None) -> float | int | None:
        if isinstance(value, float) and not math.isfinite(value):
            raise ValueError("metric value must be finite")
        return value


class Reason(StrictModel):
    code: str
    label: str
    severity: Literal["info", "warning", "blocking"]
    description: str
    metric_keys: list[str] = Field(default_factory=list)
    evidence_ids: list[str] = Field(default_factory=list)
    policy_version: str = "research-policy-v1"
    threshold: float | None = None


class PolicyCheck(StrictModel):
    """One check behind a run's research status, as that run recorded it."""

    key: Literal["prices", "volatility", "price_sources", "news_tone", "other_data"]
    label: str
    state: Literal["clear", "flagged", "not_checked"]
    finding: str
    rule: str
    # The run's reasons about this check; an info reason leaves it clear.
    reason_codes: list[str]
    value: float | None = None
    threshold: float | None = None


class AIInterpretation(StrictModel):
    sentiment_label: Literal["positive", "mixed", "neutral", "negative", "unavailable"]
    sentiment_score: float | None = Field(
        default=None, ge=-1, le=1, allow_inf_nan=False
    )
    summary: str = Field(min_length=1, max_length=600)
    evidence_ids: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    abstained: bool = False
    abstention_reason: str | None = None
    attribution: Literal["market", "sector", "company", "mixed", "unclear"] | None = (
        None
    )


class DailyBar(StrictModel):
    symbol: Symbol
    session_date: date
    open: float = Field(gt=0, allow_inf_nan=False)
    high: float = Field(gt=0, allow_inf_nan=False)
    low: float = Field(gt=0, allow_inf_nan=False)
    close: float = Field(gt=0, allow_inf_nan=False)
    adjusted_close: float = Field(gt=0, allow_inf_nan=False)
    volume: int = Field(ge=0)
    currency: Literal["USD"]
    provider: str
    retrieved_at: datetime
    adjustment_state: Literal[
        "split_adjusted", "split_and_dividend_adjusted", "unadjusted"
    ]


SECTOR_LABEL_TEMPLATE = "20-session excess return vs {}"
SECTOR_LABEL_FALLBACK = "sector ETF"
ContextStatus = Literal["available", "unavailable", "not_requested"]


class PriceWindowSession(StrictModel):
    date: date
    close: float  # the stored adjusted close
    volume: int


class ContextCloses(StrictModel):
    symbol: Symbol
    closes: list[float | None]  # aligned to the sessions; None = date missing


class PriceWindow(StrictModel):
    run_id: UUID
    symbol: Symbol
    adjustment_state: Literal[
        "split_adjusted", "split_and_dividend_adjusted", "unadjusted"
    ]
    sessions: list[PriceWindowSession]
    market: ContextCloses | None
    sector: ContextCloses | None
    price_quality: ComponentQuality
    volume_quality: ComponentQuality
    # unavailable: requested but no aligned close; not_requested: never fetched.
    market_status: ContextStatus
    sector_status: ContextStatus
    sector_symbol: Symbol | None  # the requested sector ETF, even when unavailable


def build_price_window(
    run_id: UUID | str,
    symbol: str,
    price_bars: list[Any],
    context_bars: dict[str, list[Any]] | None,
    *,
    quality: dict[str, Any],
    metrics: list[Any],
) -> PriceWindow:
    """Map a snapshot's stored bars, quality and the run's metrics to the chart."""
    bars = sorted(
        (DailyBar.model_validate(b) for b in price_bars), key=lambda b: b.session_date
    )
    context = context_bars or {}

    def aligned(key: str) -> ContextCloses:
        by_date = {
            b.session_date: b.adjusted_close
            for b in map(DailyBar.model_validate, context[key])
        }
        return ContextCloses(
            symbol=key, closes=[by_date.get(b.session_date) for b in bars]
        )

    def status(series: ContextCloses | None, requested: bool) -> ContextStatus:
        if series is not None and any(c is not None for c in series.closes):
            return "available"
        return "unavailable" if requested else "not_requested"

    # The sector ETF a run asked for is stored only in its sector metric's label.
    labels = {m["key"]: m["label"] for m in metrics}
    label = labels.get("excess_return_20_vs_sector", "")
    prefix = SECTOR_LABEL_TEMPLATE.format("")
    named = label.removeprefix(prefix) if label.startswith(prefix) else None
    sector_key = next((k for k in context if k != "SPY"), None)
    sector_symbol = sector_key or (named if named != SECTOR_LABEL_FALLBACK else None)
    market = aligned("SPY") if "SPY" in context else None
    sector = aligned(sector_key) if sector_key else None
    return PriceWindow(
        run_id=UUID(str(run_id)),
        symbol=symbol,
        adjustment_state=bars[0].adjustment_state,
        sessions=[
            PriceWindowSession(
                date=b.session_date, close=b.adjusted_close, volume=b.volume
            )
            for b in bars
        ],
        market=market,
        sector=sector,
        price_quality=quality["prices"],
        # Snapshots stored before 2026-09-20 have no volume entry.
        volume_quality=quality.get("volume", quality["prices"]),
        market_status=status(
            market, "SPY" in context or "excess_return_20_vs_spy" in labels
        ),
        sector_status=status(sector, sector_symbol is not None),
        sector_symbol=sector_symbol,
    )


class MarketSnapshot(StrictModel):
    symbol: Symbol
    bars: list[DailyBar]
    provider: str
    retrieved_at: datetime
    as_of: datetime
    latest_completed_session: date
    content_hash: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
    quality: ComponentQuality = ComponentQuality.FRESH
    context_bars: dict[str, list[DailyBar]] = Field(default_factory=dict)
    volume_quality: ComponentQuality = ComponentQuality.FRESH
    error_code: str | None = None
    missing_value_count: int = Field(default=0, ge=0)
    duplicate_session_count: int = Field(default=0, ge=0)


class EvidenceDetails(StrictModel):
    providers: list[str] = Field(default_factory=list)
    company_specific: bool | None = None
    form_type: str | None = None
    item_codes: list[str] = Field(default_factory=list)
    transaction_code: str | None = None
    direction: Literal["acquired", "disposed"] | None = None
    parse_state: Literal["parsed", "unparsed", "not_fetched"] | None = None
    tagged_symbols: list[str] = Field(default_factory=list)


class NewsItem(StrictModel):
    evidence_id: str
    provider: str
    publisher: str | None = None
    title: str
    url: str | None = None
    event_time: datetime | None = None
    retrieved_at: datetime
    content_hash: str | None = None
    source_type: SourceType = "news"
    summary: str | None = Field(default=None, max_length=2000)
    details: EvidenceDetails | None = None


class NewsSnapshot(StrictModel):
    symbol: Symbol
    items: list[NewsItem]
    provider: str
    retrieved_at: datetime
    coverage_start: datetime | None = None
    coverage_end: datetime | None = None
    quality: ComponentQuality
    error_code: str | None = None


class FilingsSnapshot(StrictModel):
    symbol: Symbol
    items: list[NewsItem]
    provider: str
    retrieved_at: datetime
    quality: ComponentQuality
    error_code: str | None = None
    cik: str | None = None
    company_name: str | None = None
    sic_code: str | None = None
    coverage_start: datetime | None = None
    coverage_end: datetime | None = None
    insider_filing_count: int = Field(default=0, ge=0)


class FundamentalsSnapshot(StrictModel):
    symbol: Symbol
    provider: str
    retrieved_at: datetime
    quality: ComponentQuality
    error_code: str | None = None
    fiscal_year: int | None = None
    period_end: date | None = None
    form: str | None = None
    revenue: float | None = Field(default=None, allow_inf_nan=False)
    prior_revenue: float | None = Field(default=None, allow_inf_nan=False)
    net_income: float | None = Field(default=None, allow_inf_nan=False)
    revenue_concept: str | None = None


class MacroObservation(StrictModel):
    series_id: str
    value: float | None = Field(allow_inf_nan=False)
    observation_date: date | None
    quality: ComponentQuality


class MacroSnapshot(StrictModel):
    provider: str
    retrieved_at: datetime
    quality: ComponentQuality
    error_code: str | None = None
    observations: list[MacroObservation] = Field(default_factory=list)


class CrossCheckClose(StrictModel):
    session_date: date
    adjusted_close: float = Field(gt=0, allow_inf_nan=False)


class PriceCrossCheckSnapshot(StrictModel):
    symbol: Symbol
    provider: str
    retrieved_at: datetime
    quality: ComponentQuality
    error_code: str | None = None
    closes: list[CrossCheckClose] = Field(default_factory=list)


class EvidenceSource(NewsItem):
    """Public API name for a persisted evidence item."""


class ProviderRecord(StrictModel):
    role: Literal["market", "news", "filings", "fundamentals", "macro", "crosscheck"]
    provider: str | None
    retrieved_at: datetime | None
    quality: RoleQuality
    error_code: str | None = None
    content_hash: str | None = None


class DataQuality(StrictModel):
    overall: OverallQuality
    prices: ComponentQuality
    news: ComponentQuality
    model: ModelQuality
    filings: RoleQuality | None = None
    fundamentals: RoleQuality | None = None
    macro: RoleQuality | None = None
    crosscheck: RoleQuality | None = None


class SnapshotProvenance(StrictModel):
    """Owner-safe provenance for the immutable snapshot a run was computed from.

    Deliberately excludes raw price bars, internal row ids and the owner id.
    """

    snapshot_id: UUID
    content_hash: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
    market_provider: str
    market_content_hash: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
    market_as_of: datetime
    market_retrieved_at: datetime
    window_start: datetime
    window_end: datetime
    news_provider: str
    news_retrieved_at: datetime
    news_coverage_start: datetime | None = None
    news_coverage_end: datetime | None = None
    news_quality: ComponentQuality
    providers: list[ProviderRecord] | None = None


class ModelInfo(StrictModel):
    provider: str
    model: str
    prompt_version: str
    failure_code: str | None = None


class VersionInfo(StrictModel):
    response_schema: str
    workflow: str
    metrics: str
    policy: str
    code: str


class ResearchRun(StrictModel):
    run_id: UUID
    symbol: Symbol
    created_at: datetime
    completed_at: datetime | None
    as_of: datetime | None
    workflow_status: WorkflowStatus
    research_status: ResearchStatus | None
    summary: str | None
    reasons: list[Reason]
    metrics: list[ResearchMetric]
    data_quality: DataQuality | None
    sources: list[EvidenceSource]
    warnings: list[str]
    model_info: ModelInfo | None
    interpretation: AIInterpretation | None
    snapshot: SnapshotProvenance | None
    versions: VersionInfo
    error_code: str | None = None
    error_message_safe: str | None = None
    # The run's last stored adjusted close, as its price chart shows; succeeded runs only.
    last_close: float | None = None
    # What the research status rests on; succeeded runs only.
    checks: list[PolicyCheck] = Field(default_factory=list)

    @property
    def public_id(self) -> UUID:
        return self.run_id


class NewestRun(StrictModel):
    run_id: UUID
    created_at: datetime
    workflow_status: WorkflowStatus


class CompletedRun(StrictModel):
    """What a symbol list shows of a succeeded run."""

    run_id: UUID
    as_of: datetime | None
    research_status: ResearchStatus | None
    last_close: float | None
    price_quality: ComponentQuality | None
    returns: list[ResearchMetric]


class ResearchSymbol(StrictModel):
    symbol: Symbol
    run_count: int
    newest: NewestRun
    # The newest succeeded run, often the same one; null when none has succeeded.
    completed: CompletedRun | None


class ResearchRunPage(StrictModel):
    items: list[ResearchRun]
    next_cursor: str | None
