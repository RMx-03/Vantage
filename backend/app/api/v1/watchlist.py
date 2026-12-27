"""The companies a user follows (ADR-0011).

A symbol travels in the body, never in the address: the host logs every address, and
what a person follows is theirs.
"""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends

from app.api.deps import AuthenticatedUser, require_verified_user
from app.domain.errors import VantageError
from app.domain.watchlist import (
    MAX_SYMBOLS,
    Watchlist,
    WatchlistChange,
    WatchlistFilings,
    WatchlistPrices,
)
from app.providers.contracts import CompanyDataProvider, HistoryProvider
from app.repositories.watchlist import WatchlistRepository
from app.services.company_page import get_company_data, get_price_history
from app.services.watchlist import read_watchlist_prices

router = APIRouter(tags=["watchlist"])

User = Annotated[AuthenticatedUser, Depends(require_verified_user)]
Repository = Annotated[WatchlistRepository, Depends(WatchlistRepository)]


@router.get("")
def read_watchlist(user: User, repo: Repository) -> Watchlist:
    return Watchlist(symbols=repo.list_owned(user.id))


@router.post("")
def add_to_watchlist(
    change: WatchlistChange, user: User, repo: Repository
) -> Watchlist:
    if not repo.add_owned(user.id, change.symbol):
        raise VantageError(
            code="WATCHLIST_FULL",
            safe_message=f"Your watchlist is full: it holds {MAX_SYMBOLS} symbols.",
        )
    return Watchlist(symbols=repo.list_owned(user.id))


@router.post("/remove")
def remove_from_watchlist(
    change: WatchlistChange, user: User, repo: Repository
) -> Watchlist:
    repo.remove_owned(user.id, change.symbol)
    return Watchlist(symbols=repo.list_owned(user.id))


@router.get("/prices")
def watchlist_prices(
    user: User,
    repo: Repository,
    history: Annotated[HistoryProvider, Depends(get_price_history)],
) -> WatchlistPrices:
    return read_watchlist_prices(history, repo.list_owned(user.id), datetime.now(UTC))


@router.get("/filings")
def watchlist_filings(
    user: User,
    repo: Repository,
    source: Annotated[CompanyDataProvider, Depends(get_company_data)],
) -> WatchlistFilings:
    return source.fetch_last_filings(repo.list_owned(user.id), datetime.now(UTC))
