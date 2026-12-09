from datetime import date, timedelta
from typing import Any

from app.domain.research import PriceWindow, build_price_window

RUN_ID = "11111111-1111-1111-1111-111111111111"
START = date(2026, 9, 1)


def _bar(symbol: str, day: date, close: float, volume: int = 1000) -> dict:
    return {
        "symbol": symbol,
        "session_date": day.isoformat(),
        "open": 1.0,
        "high": 2.0,
        "low": 0.5,
        "close": close + 100,
        "adjusted_close": close,
        "volume": volume,
        "currency": "USD",
        "provider": "alpaca",
        "retrieved_at": "2026-09-30T21:00:00Z",
        "adjustment_state": "split_and_dividend_adjusted",
    }


FRESH = {"prices": "fresh", "volume": "fresh"}
NOT_REQUESTED_SECTOR = {
    "key": "excess_return_20_vs_sector",
    "label": "20-session excess return vs sector ETF",
}
SPY_METRIC = {
    "key": "excess_return_20_vs_spy",
    "label": "20-session excess return vs SPY",
}


def _build(
    price: list[dict],
    context: dict[str, list[dict]] | None,
    quality: dict[str, Any] = FRESH,
    metrics: list[dict] | None = None,
) -> PriceWindow:
    return build_price_window(
        RUN_ID,
        "AAPL",
        price,
        context,
        quality=quality,
        metrics=[SPY_METRIC, NOT_REQUESTED_SECTOR] if metrics is None else metrics,
    )


def _series(symbol: str, base: float, skip: int | None = None) -> list[dict]:
    return [
        _bar(symbol, START + timedelta(days=i), base + i)
        for i in range(21)
        if i != skip
    ]


def test_maps_adjusted_close_and_volume_in_date_order() -> None:
    stored = list(reversed(_series("AAPL", 50.0)))
    window = _build(stored, None)
    assert isinstance(window, PriceWindow)
    assert len(window.sessions) == 21
    assert [s.date for s in window.sessions] == sorted(s.date for s in window.sessions)
    assert window.sessions[0].close == 50.0
    assert window.sessions[20].close == 70.0
    assert window.sessions[0].volume == 1000
    assert window.adjustment_state == "split_and_dividend_adjusted"


def test_context_is_aligned_by_date_and_missing_dates_are_null() -> None:
    context = {
        "SPY": _series("SPY", 400.0, skip=3),
        "XLK": _series("XLK", 200.0),
    }
    window = _build(_series("AAPL", 50.0), context)
    assert window.market is not None and window.sector is not None
    assert window.market.symbol == "SPY"
    assert len(window.market.closes) == 21
    assert window.market.closes[3] is None
    assert window.market.closes[2] == 402.0
    assert window.market.closes[4] == 404.0
    assert window.sector.symbol == "XLK"
    assert window.sector.closes[3] == 203.0


def test_absent_context_gives_no_market_or_sector() -> None:
    for context in (None, {}):
        window = _build(_series("AAPL", 50.0), context)
        assert window.market is None
        assert window.sector is None


def test_sector_is_the_non_spy_key_and_either_may_be_absent() -> None:
    only_sector = _build(_series("AAPL", 50.0), {"XLF": _series("XLF", 30.0)})
    assert only_sector.market is None
    assert only_sector.sector is not None and only_sector.sector.symbol == "XLF"
    only_spy = _build(_series("AAPL", 50.0), {"SPY": _series("SPY", 400.0)})
    assert only_spy.sector is None
    assert only_spy.market is not None


def test_payload_excludes_raw_bar_fields() -> None:
    dumped = _build(_series("AAPL", 50.0), {"SPY": _series("SPY", 400.0)}).model_dump(
        mode="json"
    )
    text = str(dumped)
    for leaked in ("open", "high", "low", "provider", "retrieved_at", "alpaca"):
        assert leaked not in text


def test_quality_of_the_stored_series_passes_through() -> None:
    window = _build(
        _series("AAPL", 50.0), None, {"prices": "stale", "volume": "partial"}
    )
    assert window.price_quality == "stale"
    assert window.volume_quality == "partial"


def test_snapshot_without_volume_quality_takes_the_price_quality() -> None:
    window = _build(_series("AAPL", 50.0), None, {"prices": "partial"})
    assert window.volume_quality == "partial"


def test_context_with_aligned_closes_is_available() -> None:
    context = {"SPY": _series("SPY", 400.0), "XLK": _series("XLK", 200.0)}
    window = _build(_series("AAPL", 50.0), context)
    assert window.market_status == "available"
    assert window.sector_status == "available"
    assert window.sector_symbol == "XLK"


def test_requested_context_without_bars_is_unavailable_not_unconfigured() -> None:
    sector_xlk = {
        "key": "excess_return_20_vs_sector",
        "label": "20-session excess return vs XLK",
    }
    window = _build(_series("AAPL", 50.0), None, metrics=[SPY_METRIC, sector_xlk])
    assert window.market is None and window.sector is None
    assert window.market_status == "unavailable"
    assert window.sector_status == "unavailable"
    assert window.sector_symbol == "XLK"


def test_context_that_shares_no_session_is_unavailable() -> None:
    later = START + timedelta(days=100)
    context = {"SPY": [], "XLK": [_bar("XLK", later, 200.0)]}
    window = _build(_series("AAPL", 50.0), context)
    assert window.market is not None and window.market.closes == [None] * 21
    assert window.market_status == "unavailable"
    assert window.sector_status == "unavailable"
    assert window.sector_symbol == "XLK"


def test_unmapped_sector_is_not_requested() -> None:
    window = _build(_series("AAPL", 50.0), {"SPY": _series("SPY", 400.0)})
    assert window.sector is None
    assert window.sector_status == "not_requested"
    assert window.sector_symbol is None
    assert window.market_status == "available"


def test_run_without_relative_metrics_requested_no_context() -> None:
    window = _build(_series("AAPL", 50.0), None, metrics=[])
    assert window.market_status == "not_requested"
    assert window.sector_status == "not_requested"
    assert window.sector_symbol is None
