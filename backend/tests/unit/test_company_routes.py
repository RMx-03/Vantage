"""The four company page routes, answered by the fixture provider."""

from collections.abc import Iterator
from datetime import UTC, date, datetime
from typing import Any
from uuid import uuid4

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.api.deps import AuthenticatedUser, get_current_user
from app.backtest.inputs import HistoryInputs
from app.core.config import settings
from app.domain.errors import VantageError
from app.main import app
from app.providers.contracts import CompanyDataProvider
from app.providers.fixture_provider import FixtureProvider
from app.providers.registry import default_registry
from app.services.company_page import get_company_data, get_price_history, read_prices

PARTS = ("prices", "financials", "filings", "insiders")
NOW = datetime(2026, 12, 27, 15, 0, tzinfo=UTC)


def sign_in(verified: bool) -> None:
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id=uuid4(), email_verified=verified
    )


@pytest.fixture()
def client() -> Iterator[TestClient]:
    app.dependency_overrides[get_company_data] = lambda: FixtureProvider()
    app.dependency_overrides[get_price_history] = lambda: FixtureProvider()
    yield TestClient(app)
    app.dependency_overrides.clear()


@pytest.mark.parametrize("part", PARTS)
def test_the_fixture_provider_answers_every_part(client: TestClient, part: str) -> None:
    sign_in(verified=True)

    response = client.get(f"/api/v1/companies/BRK.B/{part}")

    assert response.status_code == 200
    assert response.json()["symbol"] == "BRK.B"
    assert response.json()["provider"] == "fixture"


@pytest.mark.parametrize("part", PARTS)
def test_a_visitor_and_an_unconfirmed_account_are_turned_away(
    client: TestClient, part: str
) -> None:
    assert client.get(f"/api/v1/companies/MSFT/{part}").status_code == 401

    sign_in(verified=False)
    response = client.get(f"/api/v1/companies/MSFT/{part}")

    assert response.status_code == 403
    assert response.json()["detail"]["code"] == "AUTH_EMAIL_UNVERIFIED"


def test_a_malformed_symbol_is_refused(client: TestClient) -> None:
    sign_in(verified=True)

    assert client.get("/api/v1/companies/..%5Cx/prices").status_code == 422


@pytest.mark.parametrize(
    ("code", "status"), [("NOT_FOUND", 404), ("FILINGS_PROVIDER_FAILED", 503)]
)
def test_a_source_failure_reaches_the_page(
    client: TestClient, code: str, status: int
) -> None:
    class Down(FixtureProvider):
        def fetch_filings(self, symbol: str, now: datetime) -> Any:
            raise VantageError(code=code, safe_message="No.", retryable=status == 503)

    app.dependency_overrides[get_company_data] = lambda: Down()
    sign_in(verified=True)

    failed = client.get("/api/v1/companies/MSFT/filings")

    assert failed.status_code == status
    assert failed.json()["detail"]["retryable"] == (status == 503)
    assert client.get("/api/v1/companies/MSFT/financials").status_code == 200


def test_a_source_without_a_key_is_unavailable(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    app.dependency_overrides.clear()
    sign_in(verified=True)
    monkeypatch.setattr(settings, "FILINGS_PROVIDER", "none")

    response = client.get("/api/v1/companies/MSFT/filings")

    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "PROVIDER_NOT_CONFIGURED"


def test_the_configured_sec_provider_serves_the_page() -> None:
    configured = settings.model_copy(update={"SEC_USER_AGENT": "Vantage Test Suite"})

    provider = default_registry().build("filings", "edgar", configured)

    assert isinstance(provider, CompanyDataProvider)


# ----------------------------------------------------------------------- prices


class History(FixtureProvider):
    """Closes by column; records what was asked for."""

    def __init__(self, *columns: list[float]) -> None:
        self.columns = columns
        self.asked: dict[str, Any] = {}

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
        self.asked = {"start": start, "end": end, "budget": budget_seconds}
        closes = np.array(self.columns, dtype=float).T
        return HistoryInputs(
            symbols=symbols,
            benchmark=benchmark,
            sessions=np.arange("2026-12-21", "2026-12-25", dtype="datetime64[D]"),
            open_adj=closes,
            close_adj=closes,
            dollar_volume=closes,
            provider="fixture",
            retrieved_at=retrieved_at,
        )


NONE = float("nan")


def test_prices_start_when_the_company_does_and_gaps_stay_empty() -> None:
    history = History([NONE, 10.00004, NONE, 12.0], [1.0, 2.0, 3.0, 4.0])

    prices = read_prices(history, "NEW", NOW)

    assert prices.sessions[0] == date(2026, 12, 22)
    assert prices.closes == [10.0, None, 12.0]
    assert prices.spy_closes == [2.0, 3.0, 4.0]


def test_five_years_are_read_within_ten_seconds() -> None:
    history = History([1.0] * 4, [1.0] * 4)

    read_prices(history, "MSFT", NOW)

    assert history.asked == {
        "start": date(2021, 12, 24),
        "end": date(2026, 12, 24),
        "budget": 10.0,
    }


def test_spy_is_not_compared_with_itself() -> None:
    assert read_prices(History([1.0] * 4, [1.0] * 4), "SPY", NOW).spy_closes is None


def test_a_symbol_without_prices_is_not_found() -> None:
    with pytest.raises(VantageError) as raised:
        read_prices(History([NONE] * 4, [1.0] * 4), "ZZZZ", NOW)

    assert raised.value.code == "NOT_FOUND"
