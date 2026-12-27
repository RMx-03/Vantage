"""What the company page shows. It is read live and never saved (ADR-0010)."""

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict


class _Response(BaseModel):
    model_config = ConfigDict(extra="forbid")


class FinancialYear(_Response):
    """One fiscal year in US dollars. A line the company does not state is null."""

    period_end: date
    filed: date
    revenue: float | None
    gross_profit: float | None
    operating_income: float | None
    net_income: float | None
    diluted_eps: float | None
    operating_cash_flow: float | None
    capital_spending: float | None
    total_assets: float | None
    equity: float | None
    cash: float | None


class QuarterFigures(_Response):
    period_end: date
    revenue: float | None
    operating_income: float | None
    net_income: float | None
    diluted_eps: float | None


class LatestQuarter(_Response):
    """The newest quarter and the same quarter a year earlier, from one 10-Q."""

    filed: date
    current: QuarterFigures
    year_earlier: QuarterFigures | None


class CompanyFinancials(_Response):
    symbol: str
    provider: str
    retrieved_at: datetime
    status: Literal["available", "foreign_format", "none_reported"]
    stale: bool
    cash_includes_restricted: bool
    years: list[FinancialYear]
    latest_quarter: LatestQuarter | None
    # A 10-K or 10-Q whose figures the SEC has not published as data yet.
    newer_report_filed: date | None


class CompanyFiling(_Response):
    filed: date
    form: str
    item_codes: list[str]
    url: str


class CompanyFilings(_Response):
    symbol: str
    provider: str
    retrieved_at: datetime
    since: date
    items: list[CompanyFiling]


class InsiderLine(_Response):
    """The share lines of one Form 4 that have the same code and direction."""

    filed: date
    traded: date | None
    form: str
    person: str | None
    other_people: int
    role: str | None
    code: str | None
    direction: Literal["acquired", "disposed"] | None
    shares: float | None
    average_price: float | None
    value: float | None
    planned: bool
    url: str


class CompanyInsiders(_Response):
    symbol: str
    provider: str
    retrieved_at: datetime
    since: date
    lines: list[InsiderLine]
    filings_total: int
    filings_without_share_lines: int
    filings_not_loaded: int


class CompanyPrices(_Response):
    """Daily closes adjusted for splits and dividends, oldest first."""

    symbol: str
    provider: str
    retrieved_at: datetime
    sessions: list[date]
    closes: list[float | None]
    # Null when the company page is SPY's own.
    spy_closes: list[float | None] | None
