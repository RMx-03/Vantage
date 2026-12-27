"""Keyless provider that serves recorded data for demos, tests and CI.

Prices are invented. Bars are placed on the real XNYS sessions of the requested
window so a fixture run looks current; no network or key is involved.
"""

from datetime import UTC, date, datetime, timedelta
from functools import lru_cache
from importlib import resources
import hashlib
import json
from typing import Any
import zlib

import numpy as np

from app.backtest.inputs import HistoryInputs

from app.domain.company import (
    CompanyFiling,
    CompanyFilings,
    CompanyFinancials,
    CompanyInsiders,
    InsiderLine,
)
from app.domain.research import (
    ComponentQuality,
    DailyBar,
    EvidenceDetails,
    FilingsSnapshot,
    FundamentalsSnapshot,
    MacroObservation,
    MacroSnapshot,
    MarketSnapshot,
    NewsItem,
    NewsSnapshot,
)
from app.domain.watchlist import LastFiling, WatchedFiling, WatchlistFilings
from app.providers.contracts import (
    FilingsProvider,
    FundamentalsProvider,
    MacroProvider,
    MarketDataProvider,
    NewsProvider,
)
from app.services.sessions import XNYS, market_snapshot_hash, trailing_xnys_sessions


@lru_cache(maxsize=None)
def _load(name: str) -> Any:
    text = (
        resources.files("app.providers")
        .joinpath("fixtures", name)
        .read_text(encoding="utf-8")
    )
    return json.loads(text)


def _bars(
    symbol: str,
    rows: list[dict[str, Any]],
    sessions: list[date],
    retrieved_at: datetime,
) -> list[DailyBar]:
    recorded = rows[-len(sessions) :] if sessions else []
    return [
        DailyBar(
            symbol=symbol,
            session_date=session,
            open=row["open"],
            high=row["high"],
            low=row["low"],
            close=row["close"],
            adjusted_close=row["adjusted_close"],
            volume=row["volume"],
            currency="USD",
            provider="fixture",
            retrieved_at=retrieved_at,
            adjustment_state="split_and_dividend_adjusted",
        )
        for session, row in zip(sessions, recorded, strict=True)
    ]


def _fixture_walk(symbol: str, n: int) -> tuple[np.ndarray, np.ndarray]:
    """A deterministic adjusted open/close walk seeded by the symbol alone."""
    rng = np.random.default_rng(zlib.crc32(symbol.encode()))
    level = 20 + 180 * rng.random()
    closes = level * np.exp(np.cumsum(rng.normal(0.0003, 0.015, n)))
    opens = closes * np.exp(rng.normal(0, 0.004, n))
    return opens, closes


class FixtureProvider(
    MarketDataProvider,
    NewsProvider,
    FilingsProvider,
    FundamentalsProvider,
    MacroProvider,
):
    name: str = "fixture"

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
        grid = [s.date() for s in XNYS.sessions_in_range(start, end)]
        names = (*symbols, benchmark)
        walks = [_fixture_walk(name, len(grid)) for name in names]
        closes = np.column_stack([c for _, c in walks])
        return HistoryInputs(
            symbols=tuple(symbols),
            benchmark=benchmark,
            sessions=np.array(grid, dtype="datetime64[D]"),
            open_adj=np.column_stack([o for o, _ in walks]),
            close_adj=closes,
            dollar_volume=closes * 2e7,
            provider=self.name,
            retrieved_at=retrieved_at,
        )

    def fetch_daily_snapshot(
        self,
        symbol: str,
        start_session: date,
        end_session: date,
        retrieved_at: datetime,
        *,
        context_symbols: tuple[str, ...] = (),
    ) -> MarketSnapshot:
        normalized = symbol.strip().upper()
        now = retrieved_at.astimezone(UTC)
        data = _load("market.json")
        sessions = [
            s for s in trailing_xnys_sessions(end_session) if s >= start_session
        ]
        bars = _bars(normalized, data["default"], sessions, now)
        context: dict[str, list[DailyBar]] = {}
        for ctx in context_symbols:
            ctx_symbol = ctx.strip().upper()
            rows = data["SPY"] if ctx_symbol == "SPY" else data["sector"]
            context[ctx_symbol] = _bars(ctx_symbol, rows, sessions, now)
        last = sessions[-1]
        return MarketSnapshot(
            symbol=normalized,
            bars=bars,
            provider=self.name,
            retrieved_at=now,
            as_of=XNYS.session_close(last).to_pydatetime().astimezone(UTC),
            latest_completed_session=last,
            content_hash=market_snapshot_hash(normalized, bars),
            quality=ComponentQuality.FRESH,
            context_bars=context,
        )

    def fetch_company_news(
        self,
        symbol: str,
        cutoff: datetime,
        retrieved_at: datetime,
        lookback_days: int,
        limit: int = 10,
    ) -> NewsSnapshot:
        normalized = symbol.strip().upper()
        cutoff_utc = cutoff.astimezone(UTC)
        now = retrieved_at.astimezone(UTC)
        window_start = cutoff_utc - timedelta(days=lookback_days)
        items: list[NewsItem] = []
        for index, rec in enumerate(_load("news.json")):
            event_time = cutoff_utc - timedelta(hours=rec["offset_hours"])
            if not window_start < event_time <= cutoff_utc:
                continue
            title = rec["title_template"].format(symbol=normalized)
            key = f"{rec['publisher']}|{title.lower()}|{event_time.isoformat()}"
            path = rec["url_path"].format(n=normalized.lower())
            items.append(
                NewsItem(
                    evidence_id=f"fixture-{normalized}-{index}",
                    provider=self.name,
                    publisher=rec["publisher"],
                    title=title,
                    summary=rec["summary_template"].format(symbol=normalized),
                    url=f"https://example.com{path}",
                    event_time=event_time,
                    retrieved_at=now,
                    content_hash=hashlib.sha256(key.encode("utf-8")).hexdigest(),
                    details=EvidenceDetails(
                        providers=[self.name], tagged_symbols=[normalized]
                    ),
                )
            )
        items.sort(key=lambda i: i.event_time or cutoff_utc, reverse=True)
        if limit > 0:
            items = items[:limit]
        times = [i.event_time for i in items if i.event_time is not None]
        return NewsSnapshot(
            symbol=normalized,
            items=items,
            provider=self.name,
            retrieved_at=now,
            coverage_start=min(times) if times else None,
            coverage_end=max(times) if times else None,
            quality=ComponentQuality.FRESH if items else ComponentQuality.MISSING,
        )

    def fetch_filing_evidence(
        self,
        symbol: str,
        cutoff: datetime,
        retrieved_at: datetime,
        lookback_days: int,
    ) -> FilingsSnapshot:
        normalized = symbol.strip().upper()
        cutoff_utc = cutoff.astimezone(UTC)
        now = retrieved_at.astimezone(UTC)
        data = _load("filings.json")
        items: list[NewsItem] = []
        for rec in data["filings"]:
            codes: list[str] = rec["item_codes"]
            title = f"Form {rec['form_type']}"
            if codes:
                title += f" (Items {', '.join(codes)})"
            items.append(
                self._filing_item(
                    normalized,
                    rec,
                    title,
                    "filing",
                    EvidenceDetails(
                        providers=[self.name],
                        form_type=rec["form_type"],
                        item_codes=codes,
                    ),
                    cutoff_utc,
                    now,
                )
            )
        for rec in data["insiders"]:
            owner, code = rec["owner"], rec["transaction_code"]
            title = f"Form 4: {owner} ({code})" if owner and code else "Form 4"
            items.append(
                self._filing_item(
                    normalized,
                    rec,
                    title,
                    "insider_transaction",
                    EvidenceDetails(
                        providers=[self.name],
                        form_type="4",
                        transaction_code=code,
                        direction=rec["direction"],
                        parse_state=rec["parse_state"],
                    ),
                    cutoff_utc,
                    now,
                )
            )
        items.sort(key=lambda i: i.event_time or cutoff_utc, reverse=True)
        times = [i.event_time for i in items if i.event_time is not None]
        return FilingsSnapshot(
            symbol=normalized,
            items=items,
            provider=self.name,
            retrieved_at=now,
            quality=ComponentQuality.FRESH,
            cik=data["cik"],
            company_name=data["company_name"],
            sic_code=data["sic_code"],
            coverage_start=min(times) if times else None,
            coverage_end=max(times) if times else None,
            insider_filing_count=len(data["insiders"]),
        )

    def _filing_item(
        self,
        symbol: str,
        rec: dict[str, Any],
        title: str,
        source_type: Any,
        details: EvidenceDetails,
        cutoff_utc: datetime,
        retrieved_at: datetime,
    ) -> NewsItem:
        event_time = cutoff_utc - timedelta(hours=rec["offset_hours"])
        key = f"{symbol}|{rec['key']}|{title.lower()}|{event_time.isoformat()}"
        return NewsItem(
            evidence_id=f"fixture-{symbol}-{rec['key']}",
            provider=self.name,
            publisher="Fixture Filings",
            title=title,
            url=f"https://example.com{rec['url_path']}",
            event_time=event_time,
            retrieved_at=retrieved_at,
            content_hash=hashlib.sha256(key.encode("utf-8")).hexdigest(),
            source_type=source_type,
            details=details,
        )

    def fetch_fundamentals(
        self, symbol: str, retrieved_at: datetime, *, cutoff: datetime | None = None
    ) -> FundamentalsSnapshot:
        data = _load("fundamentals.json")
        return FundamentalsSnapshot(
            symbol=symbol.strip().upper(),
            provider=self.name,
            retrieved_at=retrieved_at.astimezone(UTC),
            quality=ComponentQuality.FRESH,
            fiscal_year=data["fiscal_year"],
            period_end=date.fromisoformat(data["period_end"]),
            form=data["form"],
            revenue=data["revenue"],
            prior_revenue=data["prior_revenue"],
            net_income=data["net_income"],
            revenue_concept=data["revenue_concept"],
        )

    def fetch_financials(self, symbol: str, now: datetime) -> CompanyFinancials:
        return CompanyFinancials.model_validate(
            {
                **_load("company.json")["financials"],
                "symbol": symbol.strip().upper(),
                "provider": self.name,
                "retrieved_at": now.astimezone(UTC),
            }
        )

    def fetch_filings(self, symbol: str, now: datetime) -> CompanyFilings:
        return CompanyFilings(
            symbol=symbol.strip().upper(),
            provider=self.name,
            retrieved_at=now.astimezone(UTC),
            since=now.date() - timedelta(days=365),
            items=[
                CompanyFiling(
                    filed=now.date() - timedelta(days=rec["days_ago"]),
                    form=rec["form"],
                    item_codes=rec["item_codes"],
                    url=f"https://example.com/filings/{index}",
                )
                for index, rec in enumerate(_load("company.json")["filings"])
            ],
        )

    def fetch_last_filings(self, symbols: list[str], now: datetime) -> WatchlistFilings:
        return WatchlistFilings(
            provider=self.name,
            retrieved_at=now.astimezone(UTC),
            items=[
                WatchedFiling(
                    symbol=symbol,
                    filing=LastFiling.model_validate(
                        self.fetch_filings(symbol, now)
                        .items[0]
                        .model_dump(exclude={"item_codes"})
                    ),
                )
                for symbol in symbols
            ],
            not_loaded=[],
        )

    def fetch_insiders(self, symbol: str, now: datetime) -> CompanyInsiders:
        data = _load("company.json")["insiders"]
        return CompanyInsiders(
            symbol=symbol.strip().upper(),
            provider=self.name,
            retrieved_at=now.astimezone(UTC),
            since=now.date() - timedelta(days=90),
            lines=[
                InsiderLine(
                    **rec["line"],
                    filed=now.date() - timedelta(days=rec["days_ago"]),
                    traded=now.date() - timedelta(days=rec["days_ago"] + 2),
                    url=f"https://example.com/insiders/{index}",
                )
                for index, rec in enumerate(data["lines"])
            ],
            filings_total=data["filings_total"],
            filings_without_share_lines=data["filings_without_share_lines"],
            filings_not_loaded=data["filings_not_loaded"],
        )

    def fetch_macro(self, end_session: date, retrieved_at: datetime) -> MacroSnapshot:
        return MacroSnapshot(
            provider=self.name,
            retrieved_at=retrieved_at.astimezone(UTC),
            quality=ComponentQuality.FRESH,
            observations=[
                MacroObservation(
                    series_id=rec["series_id"],
                    value=rec["value"],
                    observation_date=end_session,
                    quality=ComponentQuality.FRESH,
                )
                for rec in _load("macro.json")
            ],
        )
