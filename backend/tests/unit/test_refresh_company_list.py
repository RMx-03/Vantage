from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from app.api.deps import AuthenticatedUser, get_current_user
from app.api.v1.companies import get_company_cache
from app.main import app
from app.providers.cache import InMemoryProviderCache
from app.providers.http import ProviderHttp, ProviderHttpError, RateLimiter
from app.services.company_list import read_company_list, store_company_list
from scripts.refresh_company_list import (
    ListError,
    details,
    listed_companies,
    refresh,
)

FIELDS = ["cik", "name", "ticker", "exchange"]
APPLE = [320193, "Apple Inc.", "AAPL", "Nasdaq"]
NOW = datetime(2026, 12, 24, 9, tzinfo=UTC)


def listing(*rows: list[Any]) -> dict[str, Any]:
    return {"fields": FIELDS, "data": list(rows)}


def submission(**over: Any) -> dict[str, Any]:
    business = {"stateOrCountry": "CA", "country": None}
    return {
        "sicDescription": "Electronic Computers",
        "addresses": {"business": business},
        **over,
    }


def client(handler: Any) -> ProviderHttp:
    return ProviderHttp(
        timeout_seconds=5,
        limiter=RateLimiter(1000, 1.0),
        transport=httpx.MockTransport(handler),
        sleep=lambda _: None,
    )


def sec(
    rows: dict[str, Any], calls: list[str] | None = None, broken: tuple[int, ...] = ()
) -> Any:
    """The SEC, answering 503 once for each CIK in `broken`."""
    faults = [f"CIK{cik:010d}" for cik in broken]

    def handler(request: httpx.Request) -> httpx.Response:
        if calls is not None:
            calls.append(request.url.path)
        if request.url.path.startswith("/files/"):
            return httpx.Response(200, json=rows)
        for fault in faults:
            if fault in request.url.path:
                faults.remove(fault)
                return httpx.Response(503)
        return httpx.Response(200, json=submission())

    return handler


def test_one_row_per_company_under_its_first_ticker() -> None:
    companies = listed_companies(
        listing(
            [1652044, "Alphabet Inc.", "GOOGL", "Nasdaq"],
            APPLE,
            [1652044, "Alphabet Inc.", "GOOG", "Nasdaq"],
            [1067983, "BERKSHIRE HATHAWAY INC", "BRK-B", "NYSE"],
            [1067983, "BERKSHIRE HATHAWAY INC", "BRK-A", "NYSE"],
        )
    )
    assert [(c.ticker, c.others) for c in companies] == [
        ("GOOGL", ["GOOG"]),
        ("AAPL", []),
        ("BRK.B", ["BRK.A"]),
    ]


def test_leaves_out_otc_and_unlisted_tickers() -> None:
    companies = listed_companies(
        listing(
            [1, "Otc Only", "OTCO", "OTC"],
            [2, "No Exchange", "NONE", None],
            [3, "Both", "BOTHF", "OTC"],
            [3, "Both", "BOTH", "NYSE"],
            [4, "Cboe Co", "CBO", "CBOE"],
            [5, "Texas Co", "TXS", "TXSE"],
        )
    )
    assert [(c.ticker, c.others) for c in companies] == [
        ("BOTH", []),
        ("CBO", []),
        ("TXS", []),
    ]


def test_leaves_out_preferred_shares_units_warrants_and_rights() -> None:
    companies = listed_companies(
        listing(
            [1, "Preferred First", "PF-PA", "NYSE"],
            [1, "Preferred First", "PFX", "NYSE"],
            [2, "Only Preferred", "ONLY-P", "NYSE"],
            [3, "Blank Check", "BC", "NYSE"],
            [3, "Blank Check", "BC-UN", "NYSE"],
            [3, "Blank Check", "BC-WT", "NYSE"],
            [3, "Blank Check", "BC-RI", "NYSE"],
            [4, "Mccormick", "MKC", "NYSE"],
            [4, "Mccormick", "MKC-V", "NYSE"],
        )
    )
    assert [(c.ticker, c.others) for c in companies] == [
        ("PFX", []),
        ("BC", []),
        ("MKC", ["MKC.V"]),
    ]


def test_leaves_out_nasdaqs_unhyphenated_warrants_units_rights_and_preferred() -> None:
    companies = listed_companies(
        listing(
            [1, "Unit First", "TAVIU", "Nasdaq"],
            [1, "Unit First", "TAVI", "Nasdaq"],
            [1, "Unit First", "TAVIR", "Nasdaq"],
            [2, "Short Base", "DJT", "Nasdaq"],
            [2, "Short Base", "DJTWW", "Nasdaq"],
            [3, "Agnc", "AGNC", "Nasdaq"],
            [3, "Agnc", "AGNCP", "Nasdaq"],
            [4, "Only Units", "ONLYU", "Nasdaq"],
            [5, "Real Class", "GOOGL", "Nasdaq"],
            [5, "Real Class", "GOOG", "Nasdaq"],
            [6, "Ends In M", "PLAIM", "Nasdaq"],
            [7, "Four Letters", "SNOW", "Nasdaq"],
            [8, "Not Nasdaq", "ABCDW", "NYSE"],
        )
    )
    assert [(c.ticker, c.others) for c in companies] == [
        ("TAVI", []),
        ("DJT", []),
        ("AGNC", []),
        ("GOOGL", ["GOOG"]),
        ("PLAIM", []),
        ("SNOW", []),
        ("ABCDW", []),
    ]


@pytest.mark.parametrize(
    "payload",
    [
        [],
        {"data": [APPLE]},
        {"fields": ["name", "cik", "ticker", "exchange"], "data": [APPLE]},
        listing(),
        listing([320193, "Apple Inc.", "AAPL"]),
        listing([320193, "", "AAPL", "Nasdaq"]),
        listing([320193, "Apple Inc.", "AA PL", "Nasdaq"]),
        listing([1, "Otc Only", "OTCO", "OTC"]),
    ],
)
def test_refuses_an_empty_or_malformed_list(payload: Any) -> None:
    with pytest.raises(ListError):
        listed_companies(payload)


@pytest.mark.parametrize(
    ("business", "expected"),
    [
        ({"stateOrCountry": "CA", "country": None}, "CA"),
        ({"stateOrCountry": "", "country": "Ontario, Canada"}, "Ontario, Canada"),
        (
            {"stateOrCountry": "L2", "stateOrCountryDescription": "Ireland"},
            "Ireland",
        ),
        ({"stateOrCountry": "", "country": None}, None),
        ({}, None),
        (None, None),
    ],
)
def test_headquarters(business: Any, expected: str | None) -> None:
    payload = submission(addresses={"business": business})
    assert details(payload) == ("Electronic Computers", expected)


def test_a_missing_industry_stays_missing() -> None:
    assert details(submission(sicDescription="")) == (None, "CA")
    assert details({}) == (None, None)
    with pytest.raises(ListError):
        details([])


def test_stores_the_list() -> None:
    cache = InMemoryProviderCache()
    rows = listing(
        APPLE,
        [1652044, "Alphabet Inc.", "GOOGL", "Nasdaq"],
        [1652044, "Alphabet Inc.", "GOOG", "Nasdaq"],
    )
    assert refresh(client(sec(rows)), cache, NOW) == 2
    computers = "Electronic Computers"
    assert read_company_list(cache) == {
        "updated": "2026-12-24",
        "companies": [
            ["AAPL", "Apple Inc.", "Nasdaq", computers, "CA", []],
            ["GOOGL", "Alphabet Inc.", "Nasdaq", computers, "CA", ["GOOG"]],
        ],
    }


def test_a_refresh_replaces_the_list() -> None:
    cache = InMemoryProviderCache()
    refresh(client(sec(listing(APPLE))), cache, NOW)
    second = [2, "Second Co", "SEC", "NYSE"]
    refresh(client(sec(listing(APPLE, second))), cache, NOW.replace(day=25))
    stored = read_company_list(cache)
    assert stored is not None
    assert stored["updated"] == "2026-12-25"
    assert [row[0] for row in stored["companies"]] == ["AAPL", "SEC"]


def test_a_company_without_an_sec_record_is_kept() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.startswith("/files/"):
            return httpx.Response(200, json=listing(APPLE))
        return httpx.Response(404)

    cache = InMemoryProviderCache()
    refresh(client(handler), cache, NOW)
    stored = read_company_list(cache)
    assert stored is not None
    assert stored["companies"] == [["AAPL", "Apple Inc.", "Nasdaq", None, None, []]]


def test_asks_again_for_a_record_that_failed() -> None:
    cache = InMemoryProviderCache()
    calls: list[str] = []
    # Twice, since the HTTP client itself already asks twice.
    handler = sec(listing(APPLE), calls, broken=(320193, 320193))
    assert refresh(client(handler), cache, NOW, pause_seconds=0) == 1
    assert calls.count("/submissions/CIK0000320193.json") == 3


@pytest.mark.parametrize(("status", "asked"), [(503, 4), (403, 1)])
def test_a_failed_refresh_changes_nothing(status: int, asked: int) -> None:
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.startswith("/files/"):
            return httpx.Response(200, json=listing(APPLE))
        calls.append(request.url.path)
        return httpx.Response(status)

    cache = InMemoryProviderCache()
    with pytest.raises((ListError, ProviderHttpError)):
        refresh(client(handler), cache, NOW, pause_seconds=0)
    assert read_company_list(cache) is None
    assert len(calls) == asked


def test_a_few_unreadable_records_keep_their_stored_details() -> None:
    cache = InMemoryProviderCache()
    many = listing(*([i, f"C{i}", f"T{i}", "NYSE"] for i in range(1, 201)))
    refresh(client(sec(many)), cache, NOW)
    broken = (7,) * 4  # both rounds, and the HTTP client's own second try in each
    assert refresh(client(sec(many, broken=broken)), cache, NOW, pause_seconds=0) == 200
    stored = read_company_list(cache)
    assert stored is not None
    assert stored["companies"][6] == [
        "T7",
        "C7",
        "NYSE",
        "Electronic Computers",
        "CA",
        [],
    ]


def test_refuses_a_list_more_than_a_fifth_smaller() -> None:
    cache = InMemoryProviderCache()
    before = [["T", "C", "NYSE", None, None, []]] * 10
    store_company_list(cache, before, NOW)
    calls: list[str] = []

    def rows(count: int) -> dict[str, Any]:
        return listing(
            *([i + 1, f"C{i}", f"T{chr(65 + i)}", "NYSE"] for i in range(count))
        )

    with pytest.raises(ListError):
        refresh(client(sec(rows(7), calls)), cache, NOW)
    assert calls == ["/files/company_tickers_exchange.json"]
    stored = read_company_list(cache)
    assert stored is not None and stored["companies"] == before
    assert refresh(client(sec(rows(8))), cache, NOW) == 8


@pytest.mark.parametrize(
    "record",
    [None, {"renamed": "Electronic Computers"}, submission(sicDescription="")],
)
def test_refuses_to_replace_details_with_blanks(record: Any) -> None:
    cache = InMemoryProviderCache()
    refresh(client(sec(listing(APPLE))), cache, NOW)
    before = read_company_list(cache)

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.startswith("/files/"):
            return httpx.Response(200, json=listing(APPLE))
        if record is None:
            return httpx.Response(404)
        return httpx.Response(200, json=record)

    with pytest.raises(ListError):
        refresh(client(handler), cache, NOW)
    assert read_company_list(cache) == before


@pytest.fixture
def api() -> Any:
    cache = InMemoryProviderCache()
    app.dependency_overrides[get_company_cache] = lambda: cache
    yield TestClient(app), cache
    app.dependency_overrides.clear()


def sign_in() -> None:
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id=uuid4(), email_verified=False
    )


@pytest.mark.parametrize("encoding", ["gzip", "identity"])
def test_the_api_returns_the_list_to_signed_in_users(api: Any, encoding: str) -> None:
    http, cache = api
    row = ["AAPL", "Apple Inc.", "Nasdaq", None, "CA", []]
    store_company_list(cache, [row], NOW)
    assert http.get("/api/v1/companies").status_code == 401
    sign_in()
    response = http.get("/api/v1/companies", headers={"Accept-Encoding": encoding})
    assert response.status_code == 200
    assert response.json() == {"updated": "2026-12-24", "companies": [row]}
    assert response.headers.get("content-encoding", "identity") == encoding
    assert response.headers["cache-control"] == "private, max-age=3600"


def test_the_api_says_when_no_list_is_stored(api: Any) -> None:
    http, _ = api
    sign_in()
    response = http.get("/api/v1/companies")
    assert response.status_code == 404
    assert response.json()["detail"]["code"] == "NOT_FOUND"
