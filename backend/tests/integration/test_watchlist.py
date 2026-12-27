"""The watchlist's table, repository and routes (ADR-0011)."""

import logging
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from typing import Any
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.api.deps import AuthenticatedUser, get_current_user
from app.db.session import SessionFactory
from app.domain.watchlist import MAX_SYMBOLS
from app.main import app
from app.providers.fixture_provider import FixtureProvider
from app.repositories.watchlist import WatchlistRepository
from app.services.company_page import get_company_data, get_price_history
from tests.integration.test_migration_0005 import _alembic, _columns

pytestmark = pytest.mark.integration

BASE = "/api/v1/watchlist"
FULL = [f"A{n}" for n in range(MAX_SYMBOLS)]


@pytest.fixture
def client() -> Iterator[TestClient]:
    app.dependency_overrides[get_company_data] = lambda: FixtureProvider()
    app.dependency_overrides[get_price_history] = lambda: FixtureProvider()
    yield TestClient(app)
    app.dependency_overrides.clear()


def sign_in(user: UUID, verified: bool = True) -> None:
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id=user, email_verified=verified
    )


def fill(user: UUID) -> WatchlistRepository:
    repo = WatchlistRepository()
    for symbol in FULL:
        assert repo.add_owned(user, symbol)
    return repo


def test_each_user_has_a_list_of_their_own(client: TestClient, make_user: Any) -> None:
    owner, other = make_user("watch-owner"), make_user("watch-other")
    sign_in(owner)
    assert client.get(BASE).json() == {"symbols": [], "limit": 50}
    for symbol in ("MSFT", "BRK.B", "MSFT"):
        added = client.post(BASE, json={"symbol": symbol})
        assert added.status_code == 200
    assert added.json() == {"symbols": ["BRK.B", "MSFT"], "limit": 50}

    sign_in(other)
    assert client.get(BASE).json()["symbols"] == []
    assert client.post(f"{BASE}/remove", json={"symbol": "MSFT"}).status_code == 200

    sign_in(owner)
    assert client.get(BASE).json()["symbols"] == ["BRK.B", "MSFT"]
    for _ in range(2):
        removed = client.post(f"{BASE}/remove", json={"symbol": "MSFT"})
        assert removed.json()["symbols"] == ["BRK.B"]


def test_a_full_list_takes_no_more(client: TestClient, make_user: Any) -> None:
    owner = make_user("watch-full")
    fill(owner)
    sign_in(owner)

    refused = client.post(BASE, json={"symbol": "MSFT"})

    assert refused.status_code == 409
    assert refused.json()["detail"]["code"] == "WATCHLIST_FULL"
    assert client.post(BASE, json={"symbol": FULL[0]}).status_code == 200
    assert len(client.get(BASE).json()["symbols"]) == MAX_SYMBOLS


def test_two_adds_at_once_cannot_pass_the_limit(make_user: Any) -> None:
    owner = make_user("watch-race")
    repo = fill(owner)
    repo.remove_owned(owner, FULL[0])

    with ThreadPoolExecutor(4) as pool:
        added = list(pool.map(lambda s: repo.add_owned(owner, s), "WXYZ"))

    assert added.count(True) == 1
    assert len(repo.list_owned(owner)) == MAX_SYMBOLS


def test_prices_and_filings_cover_the_users_symbols(
    client: TestClient, make_user: Any
) -> None:
    sign_in(make_user("watch-read"))
    for symbol in ("SPY", "MSFT"):
        client.post(BASE, json={"symbol": symbol})

    prices = client.get(f"{BASE}/prices").json()
    filings = client.get(f"{BASE}/filings").json()

    assert [p["symbol"] for p in prices["items"]] == ["MSFT", "SPY"]
    assert prices["items"][0]["close"] > 0
    assert [f["symbol"] for f in filings["items"]] == ["MSFT", "SPY"]
    assert filings["items"][0]["filing"]["form"] == "8-K"
    assert filings["not_loaded"] == []


def test_a_new_users_empty_list_can_be_read(client: TestClient, make_user: Any) -> None:
    sign_in(make_user("watch-empty"))

    assert client.get(f"{BASE}/prices").json()["items"] == []
    assert client.get(f"{BASE}/filings").json()["items"] == []


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", ""),
        ("POST", ""),
        ("POST", "/remove"),
        ("GET", "/prices"),
        ("GET", "/filings"),
    ],
)
def test_a_visitor_and_an_unconfirmed_account_are_turned_away(
    client: TestClient, make_user: Any, method: str, path: str
) -> None:
    body = {"symbol": "MSFT"} if method == "POST" else None
    assert client.request(method, BASE + path, json=body).status_code == 401

    sign_in(make_user("watch-unverified"), verified=False)
    refused = client.request(method, BASE + path, json=body)

    assert refused.status_code == 403
    assert refused.json()["detail"]["code"] == "AUTH_EMAIL_UNVERIFIED"


@pytest.mark.parametrize("path", ["", "/remove"])
def test_a_malformed_symbol_is_refused(
    client: TestClient, make_user: Any, path: str
) -> None:
    sign_in(make_user("watch-malformed"))

    assert client.post(BASE + path, json={"symbol": "../x"}).status_code == 422


def test_what_a_user_follows_is_not_logged(
    client: TestClient, make_user: Any, caplog: pytest.LogCaptureFixture
) -> None:
    sign_in(make_user("watch-log"))

    with caplog.at_level(logging.DEBUG):
        client.post(BASE, json={"symbol": "ZZTOP"})
        client.get(f"{BASE}/prices")
        client.get(f"{BASE}/filings")
        client.post(f"{BASE}/remove", json={"symbol": "ZZTOP"})

    assert "ZZTOP" not in caplog.text


def test_the_list_goes_with_the_account(make_user: Any) -> None:
    owner = make_user("watch-gone")
    repo = WatchlistRepository()
    repo.add_owned(owner, "MSFT")

    with SessionFactory() as session, session.begin():
        session.execute(
            text("DELETE FROM vantage_auth.users WHERE public_id = :id"), {"id": owner}
        )

    assert repo.list_owned(owner) == []


def test_the_migration_goes_down_and_up() -> None:
    try:
        _alembic("downgrade", "20261129_0008")
        assert _columns("watchlist_symbols") == set()
    finally:
        _alembic("upgrade", "head")
    assert _columns("watchlist_symbols") == {"user_id", "symbol", "created_at"}
