"""Five years of financials for the company page, from recorded SEC records."""

import copy
import json
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
import respx

from app.domain.company import CompanyFinancials
from app.domain.errors import VantageError
from app.providers.cache import InMemoryProviderCache
from app.providers.edgar import COMPANYFACTS_URL, TICKERS_URL
from app.providers.edgar_company import EdgarCompanyProvider
from app.providers.http import RateLimiter

FIXTURES = Path(__file__).parent.parent / "fixtures" / "providers" / "edgar"
RECORDS = json.loads((FIXTURES / "companyfacts_page.json").read_text())
NOW = datetime(2026, 12, 27, 15, 0, tzinfo=UTC)
CIKS = {
    "MSFT": 789019,
    "MS": 895421,
    "NVDA": 1045810,
    "AMZN": 1018724,
    "AAPL": 320193,
    "XOM": 2115436,
    "TSM": 1046179,
    "SPY": 884394,
}
FORMER_XOM = 34088
B = 1e9


def make_provider() -> EdgarCompanyProvider:
    return EdgarCompanyProvider(
        "Vantage Test Suite",
        InMemoryProviderCache(),
        timeout_seconds=6.0,
        sleep=lambda seconds: None,
        limiter=RateLimiter(10_000, 1.0),
    )


def submissions(*rows: tuple[str, str]) -> dict[str, Any]:
    forms, filed = [form for form, _ in rows], [day for _, day in rows]
    return {
        "filings": {
            "recent": {
                "accessionNumber": [f"0000000000-26-{i:06d}" for i in range(len(rows))],
                "filingDate": filed,
                "acceptanceDateTime": [f"{day}T20:00:00.000Z" for day in filed],
                "form": forms,
                "items": ["" for _ in rows],
                "primaryDocument": ["report.htm" for _ in rows],
            }
        }
    }


def mock_sec(
    symbol: str, record: Any = None, reports: tuple[tuple[str, str], ...] = ()
) -> respx.Route:
    respx.get(url__startswith="https://data.sec.gov/submissions/").mock(
        return_value=httpx.Response(200, json=submissions(*reports))
    )
    respx.get(TICKERS_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                str(i): {"cik_str": cik, "ticker": name, "title": name}
                for i, (name, cik) in enumerate(CIKS.items())
            },
        )
    )
    record = RECORDS[symbol] if record is None else record
    response = (
        httpx.Response(404) if record is None else httpx.Response(200, json=record)
    )
    respx.get(COMPANYFACTS_URL.format(cik=FORMER_XOM)).mock(
        return_value=httpx.Response(200, json=RECORDS["XOM-former"])
    )
    return respx.get(COMPANYFACTS_URL.format(cik=CIKS[symbol])).mock(
        return_value=response
    )


def financials(symbol: str, record: Any = None) -> CompanyFinancials:
    mock_sec(symbol, record)
    return make_provider().fetch_financials(symbol, NOW)


@respx.mock
def test_five_years_of_every_line() -> None:
    result = financials("MSFT")

    assert result.status == "available"
    assert not result.stale
    assert [y.period_end.year for y in result.years] == [2022, 2023, 2024, 2025, 2026]
    newest = result.years[-1]
    assert newest.period_end == date(2026, 6, 30)
    assert newest.filed == date(2026, 7, 29)
    assert newest.revenue == 331.839 * B
    assert newest.gross_profit == 225.465 * B
    assert newest.operating_income == 155.237 * B
    assert newest.net_income == 133.749 * B
    assert newest.diluted_eps == 17.95
    assert newest.operating_cash_flow == 182.935 * B
    assert newest.capital_spending == 115.948 * B
    assert newest.total_assets == 758.376 * B
    assert newest.equity == 442.387 * B
    assert newest.cash == 20.935 * B
    assert not result.cash_includes_restricted


@respx.mock
def test_the_quarter_and_its_year_earlier_value_come_from_one_filing() -> None:
    quarter = financials("MSFT").latest_quarter

    assert quarter is not None and quarter.year_earlier is not None
    assert quarter.filed == date(2026, 10, 28)
    assert quarter.current.model_dump() == {
        "period_end": date(2026, 9, 30),
        "revenue": 92.279 * B,
        "operating_income": 45.915 * B,
        "net_income": 36.629 * B,
        "diluted_eps": 4.92,
    }
    assert quarter.year_earlier.period_end == date(2025, 9, 30)
    assert quarter.year_earlier.revenue == 77.673 * B
    assert quarter.year_earlier.diluted_eps == 3.72


@respx.mock
def test_a_bank_has_no_gross_profit_operating_income_or_capital_spending() -> None:
    result = financials("MS")

    assert result.years[-1].revenue == 70.645 * B
    assert result.years[-1].net_income == 16.861 * B
    for year in result.years:
        assert year.gross_profit is None
        assert year.operating_income is None
        assert year.capital_spending is None


@respx.mock
def test_eps_from_before_a_share_split_is_not_shown() -> None:
    # Nvidia's older 10-Ks read 3.85 for fiscal 2022, before its 10-for-1 split.
    years = financials("NVDA").years

    assert [y.diluted_eps for y in years] == [None, None, 1.19, 2.94, 4.9]
    assert years[0].net_income == 9.752 * B


@respx.mock
def test_a_line_keeps_one_definition_and_reads_the_newest() -> None:
    # Nvidia moved to another capital spending label years ago.
    years = financials("NVDA").years

    assert years[-1].capital_spending is not None


@respx.mock
def test_running_totals_in_a_10q_are_not_years() -> None:
    years = financials("AMZN").years

    assert [y.period_end for y in years] == [
        date(year, 12, 31) for year in range(2021, 2026)
    ]


@respx.mock
def test_no_quarter_older_than_the_newest_year() -> None:
    # Apple's 10-K of October 2026 is newer than its last 10-Q.
    result = financials("AAPL")

    assert result.years[-1].period_end > date(2026, 9, 1)
    assert result.latest_quarter is None


@respx.mock
def test_years_filed_under_a_former_registration_are_found() -> None:
    result = financials("XOM")

    assert len(result.years) == 5
    assert result.years[-1].period_end == date(2025, 12, 31)
    assert result.latest_quarter is not None
    assert result.latest_quarter.current.period_end == date(2026, 9, 30)


@respx.mock
@pytest.mark.parametrize(
    ("symbol", "status"), [("TSM", "foreign_format"), ("SPY", "none_reported")]
)
def test_no_figures_gives_the_reason(symbol: str, status: str) -> None:
    result = financials(symbol)

    assert result.status == status
    assert result.years == []
    assert result.latest_quarter is None


@respx.mock
@pytest.mark.parametrize("symbol", ["MSFT", "MS", "NVDA", "AMZN", "AAPL", "XOM"])
def test_the_page_and_a_run_agree(symbol: str) -> None:
    mock_sec(symbol)
    provider = make_provider()
    newest = provider.fetch_financials(symbol, NOW).years[-1]
    run = provider.fetch_fundamentals(symbol, NOW)

    assert (newest.period_end, newest.revenue, newest.net_income) == (
        run.period_end,
        run.revenue,
        run.net_income,
    )


@respx.mock
def test_a_year_without_a_figure_stays_empty() -> None:
    record = copy.deepcopy(RECORDS["MSFT"])
    assets = record["facts"]["us-gaap"]["Assets"]["units"]["USD"]
    assets[:] = [row for row in assets if row["end"] != "2024-06-30"]

    years = financials("MSFT", record).years

    assert [y.total_assets is None for y in years] == [False, False, True, False, False]


@respx.mock
def test_a_company_without_revenue_still_has_its_other_lines() -> None:
    record = copy.deepcopy(RECORDS["MSFT"])
    for concept in list(record["facts"]["us-gaap"]):
        if concept.startswith("Revenue"):
            del record["facts"]["us-gaap"][concept]

    newest = financials("MSFT", record).years[-1]

    assert newest.revenue is None
    assert newest.net_income == 133.749 * B


@respx.mock
def test_a_renamed_line_is_filled_when_both_labels_agree() -> None:
    # Alphabet and Comcast changed revenue labels but not the figures.
    record = copy.deepcopy(RECORDS["MSFT"])
    gaap = record["facts"]["us-gaap"]
    rows = gaap["RevenueFromContractWithCustomerExcludingAssessedTax"]["units"]["USD"]
    gaap["Revenues"] = {
        "units": {"USD": [row for row in rows if row["end"] != "2024-06-30"]}
    }
    assert financials("MSFT", record).years[2].revenue == 245.122 * B

    # One year that differs means the labels do not mean the same thing.
    gaap["RevenueFromContractWithCustomerExcludingAssessedTax"] = {
        "units": {
            "USD": [
                {**row, "val": row["val"] - (row["end"] == "2025-06-30") * 5 * B}
                for row in rows
            ]
        }
    }
    assert financials("MSFT", record).years[2].revenue is None


@respx.mock
def test_a_quarter_is_hidden_when_the_sec_has_a_newer_report() -> None:
    # The SEC's data for Prologis and Duke Energy trails their filings by months.
    mock_sec("MSFT", reports=(("10-Q", "2026-12-20"), ("10-Q", "2026-10-28")))

    result = make_provider().fetch_financials("MSFT", NOW)

    assert result.latest_quarter is None
    assert result.newer_report_filed == date(2026, 12, 20)
    assert len(result.years) == 5


@respx.mock
def test_a_report_already_in_the_data_is_not_a_newer_one() -> None:
    mock_sec("MSFT", reports=(("8-K", "2026-12-20"), ("10-Q", "2026-10-28")))

    result = make_provider().fetch_financials("MSFT", NOW)

    assert result.latest_quarter is not None
    assert result.newer_report_filed is None


@respx.mock
def test_equity_leaves_out_the_part_owned_by_others() -> None:
    record = copy.deepcopy(RECORDS["MSFT"])
    gaap = record["facts"]["us-gaap"]
    total = copy.deepcopy(gaap.pop("StockholdersEquity"))
    gaap["StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"] = (
        total
    )
    minority = copy.deepcopy(total)
    minority["units"]["USD"] = [
        {**row, "val": 1.0 * B}
        for row in total["units"]["USD"]
        if row["end"] != "2025-06-30"
    ]
    gaap["MinorityInterest"] = minority

    years = financials("MSFT", record).years

    assert years[-1].equity == 441.387 * B
    assert years[-2].equity is None  # the part owned by others is not stated

    # Johnson & Johnson last stated one long ago, so its total is its own.
    minority["units"]["USD"] = [
        {**row, "end": "2015-06-30"} for row in minority["units"]["USD"][:1]
    ]
    assert financials("MSFT", record).years[-1].equity == 442.387 * B


@respx.mock
def test_cash_that_includes_restricted_cash_is_marked() -> None:
    record = copy.deepcopy(RECORDS["MSFT"])
    gaap = record["facts"]["us-gaap"]
    gaap["CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"] = gaap.pop(
        "CashAndCashEquivalentsAtCarryingValue"
    )

    result = financials("MSFT", record)

    assert result.years[-1].cash == 20.935 * B
    assert result.cash_includes_restricted


@respx.mock
def test_figures_older_than_18_months_are_stale() -> None:
    mock_sec("MSFT")

    late = make_provider().fetch_financials("MSFT", NOW + timedelta(days=500))

    assert late.stale


@respx.mock
def test_a_second_view_the_same_day_downloads_nothing() -> None:
    route = mock_sec("MSFT")
    provider = make_provider()

    first = provider.fetch_financials("MSFT", NOW)
    second = provider.fetch_financials("msft", NOW + timedelta(hours=1))

    assert route.call_count == 1
    assert second == first  # including when the data was retrieved


@respx.mock
def test_an_unknown_symbol_is_not_found() -> None:
    mock_sec("MSFT")

    with pytest.raises(VantageError) as raised:
        make_provider().fetch_financials("ZZZZ", NOW)

    assert raised.value.code == "NOT_FOUND"


@respx.mock
def test_a_source_that_is_down_is_a_retryable_failure() -> None:
    mock_sec("MSFT").mock(return_value=httpx.Response(503))

    with pytest.raises(VantageError) as raised:
        make_provider().fetch_financials("MSFT", NOW)

    assert raised.value.code == "FILINGS_PROVIDER_FAILED"
    assert raised.value.retryable
