"""Prices of the companies a user follows, read live and never saved (ADR-0011)."""

from datetime import datetime

import numpy as np

from app.domain.watchlist import WatchedPrice, WatchlistPrices
from app.providers.contracts import HistoryProvider
from app.services.company_page import BENCHMARK, PRICE_BUDGET_SECONDS
from app.services.sessions import latest_completed_xnys_session, trailing_xnys_sessions

# The 20-session return needs 21 closes; one spare for when the provider holds back the
# newest session because it closed less than 15 minutes ago.
SESSIONS_READ = 22


def read_watchlist_prices(
    history: HistoryProvider, symbols: list[str], now: datetime
) -> WatchlistPrices:
    end = latest_completed_xnys_session(now)
    inputs = history.fetch_daily_history(
        tuple(symbols),
        BENCHMARK,
        trailing_xnys_sessions(end, SESSIONS_READ)[0],
        end,
        now,
        budget_seconds=PRICE_BUDGET_SECONDS,
    )
    spy_20 = _return(inputs.close_adj[:, -1], 20)
    items = []
    for symbol, closes in zip(symbols, inputs.close_adj.T, strict=False):
        own_20 = _return(closes, 20)
        excess = None
        if symbol != BENCHMARK and own_20 is not None and spy_20 is not None:
            excess = own_20 - spy_20
        items.append(
            WatchedPrice(
                symbol=symbol,
                close=None if np.isnan(closes[-1]) else round(float(closes[-1]), 4),
                return_1_session=_return(closes, 1),
                return_5_sessions=_return(closes, 5),
                return_20_sessions=own_20,
                excess_return_20_vs_spy=excess,
            )
        )
    return WatchlistPrices(
        provider=inputs.provider,
        retrieved_at=now,
        session=inputs.session_dates[-1],
        items=items,
    )


def _return(closes: np.ndarray, sessions: int) -> float | None:
    if len(closes) <= sessions:
        return None
    change = float(closes[-1] / closes[-1 - sessions] - 1)
    return None if np.isnan(change) else change
