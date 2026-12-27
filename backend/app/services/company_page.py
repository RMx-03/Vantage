"""Reads for the company page. Nothing here is saved (ADR-0010)."""

from datetime import UTC, date, datetime, timedelta

import numpy as np

from app.core.config import settings
from app.domain.company import CompanyPrices
from app.domain.errors import VantageError
from app.providers.contracts import CompanyDataProvider, HistoryProvider
from app.providers.registry import default_registry, history_provider
from app.services.sessions import latest_completed_xnys_session

BENCHMARK = "SPY"
PRICE_DAYS = 5 * 365 + 1
# Heroku ends a request at 30 s; the Workbench reads far more, in the background.
PRICE_BUDGET_SECONDS = 10.0


def get_company_data() -> CompanyDataProvider:
    provider = default_registry().build("filings", settings.FILINGS_PROVIDER, settings)
    if not isinstance(provider, CompanyDataProvider):
        raise _not_configured("SEC filings")
    return provider


def get_price_history() -> HistoryProvider:
    provider = history_provider(
        default_registry().build("market", settings.MARKET_PROVIDER, settings)
    )
    if provider is None:
        raise _not_configured("Price history")
    return provider


def read_prices(
    history: HistoryProvider, symbol: str, now: datetime | None = None
) -> CompanyPrices:
    """Up to five years of closes, from the first day the company has one."""
    now = now or datetime.now(UTC)
    end = latest_completed_xnys_session(now)
    inputs = history.fetch_daily_history(
        (symbol,),
        BENCHMARK,
        end - timedelta(days=PRICE_DAYS),
        end,
        now,
        budget_seconds=PRICE_BUDGET_SECONDS,
    )
    closes = inputs.close_adj[:, 0]
    traded = np.flatnonzero(~np.isnan(closes))
    if not traded.size:
        raise VantageError(
            code="NOT_FOUND", safe_message="No prices were found for this symbol."
        )
    first = int(traded[0])
    sessions: list[date] = inputs.session_dates[first:]
    return CompanyPrices(
        symbol=symbol,
        provider=inputs.provider,
        retrieved_at=now,
        sessions=sessions,
        closes=_closes(closes[first:]),
        spy_closes=(
            None if symbol == BENCHMARK else _closes(inputs.close_adj[first:, 1])
        ),
    )


def _closes(column: np.ndarray) -> list[float | None]:
    return [None if np.isnan(v) else round(float(v), 4) for v in column]


def _not_configured(source: str) -> VantageError:
    return VantageError(
        code="PROVIDER_NOT_CONFIGURED", safe_message=f"{source} is not configured."
    )
