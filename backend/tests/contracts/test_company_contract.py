"""Company page OpenAPI contract."""

import json
from pathlib import Path

from app.main import app
from tests.contracts.test_openapi_contract import canonicalize

PATHS = [
    f"/api/v1/companies/{{symbol}}/{part}"
    for part in ("prices", "financials", "filings", "insiders")
]


def test_company_contract_matches_snapshot() -> None:
    snapshot = Path(__file__).parent / "companies.openapi.json"
    assert snapshot.exists(), f"Snapshot missing: {snapshot}"
    expected = json.loads(snapshot.read_text(encoding="utf-8"))
    assert canonicalize(app.openapi(), paths=PATHS) == expected
