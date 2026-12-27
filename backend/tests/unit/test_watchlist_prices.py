"""Closes and returns of followed companies, all from one session."""

from datetime import UTC, date, datetime
from typing import Any

import numpy as np
import pytest

from app.backtest.inputs import HistoryInputs
from app.providers.fixture_provider import FixtureProvider
from app.services.sessions import XNYS
from app.services.watchlist import read_watchlist_prices

NOW = datetime(2026, 12, 27, 15, 0, tzinfo=UTC)
NONE = float("nan")


class History(FixtureProvider):
    """The last closes of each symbol, then SPY's; earlier sessions close at 100."""

    def __init__(self, **closes: dict[int, float]) -> None:
        self.closes = closes
        self.budget = 0.0

    def fetch_daily_history(
        self,
        symbols: tuple[str, ...],
        benchmark: str,
        start: date,
        end: date,
        retrieved_at: datetime,
        *,
        budget_seconds: float = 0,
    ) -> HistoryInputs:
        self.budget = budget_seconds
        grid = [s.date() for s in XNYS.sessions_in_range(start, end)]
        table = np.full((len(grid), len(symbols) + 1), 100.0)
        for j, name in enumerate((*symbols, benchmark)):
            for sessions_ago, close in self.closes.get(name, {}).items():
                table[-1 - sessions_ago, j] = close
        return HistoryInputs(
            symbols=symbols,
            benchmark=benchmark,
            sessions=np.array(grid, dtype="datetime64[D]"),
            open_adj=table,
            close_adj=table,
            dollar_volume=table,
            provider="fixture",
            retrieved_at=retrieved_at,
        )


def read(history: History, *symbols: str) -> Any:
    return read_watchlist_prices(history, list(symbols), NOW)


def test_returns_are_counted_in_sessions_across_a_holiday() -> None:
    # Friday 25 December was a holiday, so 24 December is the last session.
    history = History(
        MSFT={0: 110.0, 1: 100.0, 5: 88.0, 20: 200.0, 21: 1.0},
        SPY={0: 105.0, 20: 100.0},
    )

    result = read(history, "MSFT")

    assert result.session == date(2026, 12, 24)
    (msft,) = result.items
    assert (msft.symbol, msft.close) == ("MSFT", 110.0)
    assert msft.return_1_session == pytest.approx(0.10)
    assert msft.return_5_sessions == pytest.approx(0.25)
    assert msft.return_20_sessions == pytest.approx(-0.45)
    assert msft.excess_return_20_vs_spy == pytest.approx(-0.50)
    assert history.budget == 10.0


def test_a_missing_close_empties_only_the_returns_that_need_it() -> None:
    (msft,) = read(History(MSFT={5: NONE}), "MSFT").items

    assert msft.return_1_session == 0
    assert msft.return_5_sessions is None
    assert msft.return_20_sessions == 0


def test_a_symbol_without_a_last_close_has_no_values() -> None:
    gone, msft = read(History(GONE={0: NONE}), "GONE", "MSFT").items

    assert gone.model_dump(exclude={"symbol"}) == {
        "close": None,
        "return_1_session": None,
        "return_5_sessions": None,
        "return_20_sessions": None,
        "excess_return_20_vs_spy": None,
    }
    assert msft.close == 100


def test_the_difference_from_spy_needs_spys_closes() -> None:
    (msft,) = read(History(SPY={20: NONE}), "MSFT").items

    assert msft.return_20_sessions == 0
    assert msft.excess_return_20_vs_spy is None


def test_spy_is_not_compared_with_itself() -> None:
    (spy,) = read(History(), "SPY").items

    assert spy.return_20_sessions == 0
    assert spy.excess_return_20_vs_spy is None
