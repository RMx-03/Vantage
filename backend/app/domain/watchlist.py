"""The companies a user follows. Only their symbols are saved (ADR-0011)."""

from datetime import date, datetime

from pydantic import BaseModel, ConfigDict

from app.domain.research import Symbol

MAX_SYMBOLS = 50


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class WatchlistChange(_Strict):
    symbol: Symbol


class Watchlist(_Strict):
    symbols: list[str]
    limit: int = MAX_SYMBOLS


class WatchedPrice(_Strict):
    """Values at the list's session; one that needs a missing close is null."""

    symbol: str
    close: float | None
    return_1_session: float | None
    return_5_sessions: float | None
    return_20_sessions: float | None
    # Also null for SPY itself.
    excess_return_20_vs_spy: float | None


class WatchlistPrices(_Strict):
    provider: str
    retrieved_at: datetime
    session: date
    items: list[WatchedPrice]


class LastFiling(_Strict):
    form: str
    filed: date
    url: str


class WatchedFiling(_Strict):
    symbol: str
    # Null when nothing the app reads was filed in the last year.
    filing: LastFiling | None


class WatchlistFilings(_Strict):
    provider: str
    retrieved_at: datetime
    items: list[WatchedFiling]
    # Symbols the SEC did not answer for in time; asking again can load them.
    not_loaded: list[str]
