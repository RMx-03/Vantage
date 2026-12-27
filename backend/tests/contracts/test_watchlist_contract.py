"""Watchlist OpenAPI contract."""

import json
from pathlib import Path

from app.main import app
from tests.contracts.test_openapi_contract import canonicalize

PATHS = [f"/api/v1/watchlist{part}" for part in ("", "/filings", "/prices", "/remove")]


def test_watchlist_contract_matches_snapshot() -> None:
    snapshot = Path(__file__).parent / "watchlist.openapi.json"
    expected = json.loads(snapshot.read_text(encoding="utf-8"))
    assert canonicalize(app.openapi(), paths=PATHS) == expected
