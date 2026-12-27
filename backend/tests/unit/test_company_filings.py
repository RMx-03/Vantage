"""A year of filings and 90 days of insider lines for the company page."""

from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
import pytest
import respx

from app.domain.errors import VantageError
from app.providers.cache import InMemoryProviderCache
from app.providers.edgar import SUBMISSIONS_URL, TICKERS_URL
from app.providers.edgar_company import FORM4_MAX, EdgarCompanyProvider
from app.providers.http import ProviderHttpError, RateLimiter

NOW = datetime(2026, 12, 27, 15, 0, tzinfo=UTC)
TODAY = date(2026, 12, 27)
MSFT, XOM, FORMER_XOM = 789019, 2115436, 34088
ARCHIVE = "https://www.sec.gov/Archives/edgar/data/"
Filing = tuple[str, str, date, str]  # accession, form, filed, items


def make_provider(cache: Any = None, form4_limiter: Any = None) -> EdgarCompanyProvider:
    return EdgarCompanyProvider(
        "Vantage Test Suite",
        cache if cache is not None else InMemoryProviderCache(),
        timeout_seconds=6.0,
        sleep=lambda seconds: None,
        limiter=RateLimiter(10_000, 1.0),
        form4_limiter=form4_limiter or RateLimiter(10_000, 1.0),
    )


def submissions(filings: list[Filing]) -> dict[str, Any]:
    return {
        "name": "A company",
        "filings": {
            "recent": {
                "accessionNumber": [f[0] for f in filings],
                "form": [f[1] for f in filings],
                "filingDate": [f[2].isoformat() for f in filings],
                "acceptanceDateTime": [f"{f[2]}T20:00:00.000Z" for f in filings],
                "items": [f[3] for f in filings],
                "primaryDocument": ["xslF345X05/doc.xml" for _ in filings],
            }
        },
    }


def mock_sec(filings: list[Filing], former: list[Filing] | None = None) -> None:
    respx.get(TICKERS_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "0": {"cik_str": MSFT, "ticker": "MSFT", "title": "Microsoft"},
                "1": {"cik_str": XOM, "ticker": "XOM", "title": "Exxon Mobil"},
            },
        )
    )
    for cik in (MSFT, XOM):
        respx.get(SUBMISSIONS_URL.format(cik=cik)).mock(
            return_value=httpx.Response(200, json=submissions(filings))
        )
    respx.get(SUBMISSIONS_URL.format(cik=FORMER_XOM)).mock(
        return_value=httpx.Response(200, json=submissions(former or []))
    )


def line(
    code: str = "S",
    shares: str = "100",
    price: str | None = "10",
    direction: str = "D",
    traded: str = "2026-12-14",
) -> str:
    priced = f"<value>{price}</value>" if price is not None else "<footnoteId id='F1'/>"
    return f"""<nonDerivativeTransaction>
      <transactionDate><value>{traded}</value></transactionDate>
      <transactionCoding><transactionCode>{code}</transactionCode></transactionCoding>
      <transactionAmounts>
        <transactionShares><value>{shares}</value></transactionShares>
        <transactionPricePerShare>{priced}</transactionPricePerShare>
        <transactionAcquiredDisposedCode><value>{direction}</value>
        </transactionAcquiredDisposedCode>
      </transactionAmounts>
    </nonDerivativeTransaction>"""


OFFICER = "<isOfficer>1</isOfficer><officerTitle>Chief  Officer</officerTitle>"


def form4(
    *lines: str,
    role: str = OFFICER,
    plan: str = "0",
    owners: int = 1,
    issuer: int = MSFT,
) -> str:
    people = "".join(
        f"""<reportingOwner>
          <reportingOwnerId><rptOwnerName>Person {n}</rptOwnerName></reportingOwnerId>
          <reportingOwnerRelationship>{role}</reportingOwnerRelationship>
        </reportingOwner>"""
        for n in range(1, owners + 1)
    )
    return f"""<?xml version="1.0"?><ownershipDocument>
      <issuer><issuerCik>{issuer:010d}</issuerCik></issuer>{people}
      <aff10b5One>{plan}</aff10b5One>
      <nonDerivativeTable>{"".join(lines)}</nonDerivativeTable>
    </ownershipDocument>"""


def mock_form4(accession: str, text: str, cik: int = MSFT) -> respx.Route:
    return respx.get(f"{ARCHIVE}{cik}/{accession.replace('-', '')}/doc.xml").mock(
        return_value=httpx.Response(200, text=text)
    )


def one_filing(text: str, form: str = "4") -> Any:
    mock_sec([("a-1", form, date(2026, 12, 16), "")])
    mock_form4("a-1", text)
    return make_provider().fetch_insiders("MSFT", NOW)


# ---------------------------------------------------------------------- filings


@respx.mock
def test_a_year_of_filings_newest_first() -> None:
    mock_sec(
        [
            ("a-4", "8-K", TODAY - timedelta(days=366), ""),
            ("a-3", "10-K/A", TODAY - timedelta(days=365), ""),
            ("a-1", "4", TODAY, ""),
            ("a-2", "8-K", date(2026, 12, 9), "2.02, 9.01"),
        ]
    )

    result = make_provider().fetch_filings("msft", NOW)

    assert result.symbol == "MSFT"
    assert result.since == TODAY - timedelta(days=365)
    assert [(i.form, i.item_codes) for i in result.items] == [
        ("8-K", ["2.02", "9.01"]),
        ("10-K/A", []),
    ]
    assert result.items[0].url == f"{ARCHIVE}{MSFT}/a2/a-2-index.htm"


@respx.mock
def test_filings_of_a_former_registration_link_to_it() -> None:
    both = ("x-2", "8-K", date(2026, 7, 1), "")
    mock_sec(
        [("x-1", "10-Q", date(2026, 11, 2), ""), both],
        former=[both, ("x-3", "10-K", date(2026, 2, 18), "")],
    )

    items = make_provider().fetch_filings("XOM", NOW).items

    assert [i.url.split("/data/")[1].split("/")[0] for i in items] == [
        str(XOM),
        str(XOM),
        str(FORMER_XOM),
    ]


@respx.mock
def test_an_unknown_symbol_is_not_found() -> None:
    mock_sec([])

    with pytest.raises(VantageError) as raised:
        make_provider().fetch_filings("ZZZZ", NOW)

    assert raised.value.code == "NOT_FOUND"


@respx.mock
def test_a_page_view_does_not_hide_later_filings_from_a_run() -> None:
    cache = InMemoryProviderCache()
    provider = make_provider(cache)
    mock_sec([])
    provider.fetch_filings("MSFT", NOW)
    mock_sec([("a-1", "8-K", TODAY, "")])

    later = NOW + timedelta(hours=8)
    run = provider.fetch_filing_evidence("MSFT", later, later, 30)

    assert len(run.items) == 1


# --------------------------------------------------------------------- insiders


@respx.mock
def test_lines_with_one_code_are_added_up_at_a_weighted_price() -> None:
    result = one_filing(
        form4(
            line(shares="100", price="10", traded="2026-12-13"),
            line(shares="300", price="20"),
            line(code="G", shares="5", price="0"),
        )
    )

    sale, gift = result.lines
    assert (sale.code, sale.direction, sale.shares) == ("S", "disposed", 400)
    assert (sale.average_price, sale.value) == (17.5, 7000)
    assert sale.traded == date(2026, 12, 14)
    assert (sale.person, sale.role, sale.other_people) == (
        "Person 1",
        "Chief Officer",
        0,
    )
    assert sale.url == f"{ARCHIVE}{MSFT}/a1/a-1-index.htm"
    assert (gift.shares, gift.average_price, gift.value) == (5, None, None)
    assert (result.filings_total, result.filings_not_loaded) == (1, 0)


@respx.mock
def test_a_price_missing_from_one_line_gives_no_average() -> None:
    (sale,) = one_filing(form4(line(price="10"), line(price=None))).lines

    assert sale.shares == 200
    assert sale.average_price is None
    assert sale.value is None


@respx.mock
@pytest.mark.parametrize(
    ("role", "shown"),
    [
        ("<isDirector>1</isDirector>", "Director"),
        ("<isTenPercentOwner>true</isTenPercentOwner>", "10% owner"),
        ("<isOther>1</isOther><otherText>Trustee</otherText>", "Trustee"),
        ("<isDirector>0</isDirector>", None),
    ],
)
def test_the_persons_role(role: str, shown: str | None) -> None:
    (sale,) = one_filing(form4(line(), role=role, owners=3)).lines

    assert sale.role == shown
    assert sale.other_people == 2


@respx.mock
def test_only_market_trades_can_be_planned_ahead() -> None:
    sale, tax = one_filing(form4(line(), line(code="F"), plan="1")).lines

    assert sale.planned
    assert not tax.planned


@respx.mock
def test_a_filing_with_only_options_is_counted_not_listed() -> None:
    result = one_filing(form4())

    assert result.lines == []
    assert result.filings_without_share_lines == 1
    assert result.filings_not_loaded == 0


@respx.mock
def test_unsafe_xml_is_refused_and_not_kept() -> None:
    bomb = '<!DOCTYPE x [<!ENTITY a "b">]>' + form4(line()).split("?>")[1]
    result = one_filing(bomb)

    assert result.lines == []
    assert result.filings_not_loaded == 1


@respx.mock
def test_only_the_last_90_days_are_read() -> None:
    mock_sec([("a-1", "4", TODAY - timedelta(days=91), "")])

    result = make_provider().fetch_insiders("MSFT", NOW)

    assert result.since == TODAY - timedelta(days=90)
    assert result.filings_total == 0


@respx.mock
def test_filings_past_the_limit_are_reported_as_not_loaded() -> None:
    mock_sec([(f"a-{n}", "4", TODAY, "") for n in range(FORM4_MAX + 5)])
    route = respx.get(url__startswith=ARCHIVE).mock(
        return_value=httpx.Response(200, text=form4(line()))
    )

    result = make_provider().fetch_insiders("MSFT", NOW)

    assert route.call_count == FORM4_MAX
    assert result.filings_total == FORM4_MAX + 5
    assert result.filings_not_loaded == 5


@respx.mock
def test_the_next_visit_loads_the_filings_past_the_limit() -> None:
    mock_sec([(f"a-{n}", "4", TODAY, "") for n in range(FORM4_MAX + 5)])
    route = respx.get(url__startswith=ARCHIVE).mock(
        return_value=httpx.Response(200, text=form4(line()))
    )
    provider = make_provider()
    provider.fetch_insiders("MSFT", NOW)

    second = provider.fetch_insiders("MSFT", NOW)

    assert route.call_count == FORM4_MAX + 5
    assert len(second.lines) == FORM4_MAX + 5
    assert second.filings_not_loaded == 0


@respx.mock
def test_forms_about_another_companys_shares_are_left_out() -> None:
    # The SEC lists Blackstone's own trades in other companies under Blackstone.
    result = one_filing(form4(line(), issuer=1))

    assert result.lines == []
    assert result.filings_total == 0
    assert result.filings_without_share_lines == 0


@respx.mock
def test_forms_from_before_a_new_registration_are_the_companys_own() -> None:
    mock_sec([], former=[("x-1", "4", TODAY, "")])
    mock_form4("x-1", form4(line(), issuer=FORMER_XOM), cik=FORMER_XOM)

    assert len(make_provider().fetch_insiders("XOM", NOW).lines) == 1


@respx.mock
def test_a_failed_download_is_tried_again_and_a_finished_one_is_kept() -> None:
    provider = make_provider()
    mock_sec([("a-1", "4", TODAY, ""), ("a-2", "4", TODAY, "")])
    good = mock_form4("a-1", form4(line()))
    bad = mock_form4("a-2", form4(line())).mock(return_value=httpx.Response(404))
    first = provider.fetch_insiders("MSFT", NOW)
    bad.mock(return_value=httpx.Response(200, text=form4(line())))
    second = provider.fetch_insiders("MSFT", NOW)

    assert (len(first.lines), first.filings_not_loaded) == (1, 1)
    assert (len(second.lines), second.filings_not_loaded) == (2, 0)
    assert good.call_count == 1


@respx.mock
def test_the_page_leaves_sec_requests_for_a_run() -> None:
    # The page stops at its own limit, well under the 8 a second they share.
    mock_sec([(f"a-{n}", "4", TODAY, "") for n in range(10)])
    respx.get(url__startswith=ARCHIVE).mock(
        return_value=httpx.Response(200, text=form4(line()))
    )
    shared = RateLimiter(8, 1.0, max_wait_seconds=0, clock=lambda: 0.0)
    provider = EdgarCompanyProvider(
        "Vantage Test Suite",
        InMemoryProviderCache(),
        timeout_seconds=6.0,
        sleep=lambda seconds: None,
        limiter=shared,
        form4_limiter=RateLimiter(4, 1.0, max_wait_seconds=0, clock=lambda: 0.0),
    )

    result = provider.fetch_insiders("MSFT", NOW)

    assert len(result.lines) == 4
    assert result.filings_not_loaded == 6
    # The ticker map, the filing list and four Form 4s leave two of the eight.
    shared.acquire()
    shared.acquire()
    with pytest.raises(ProviderHttpError):
        shared.acquire()


# ---------------------------------------------------------- the watchlist's filings


@respx.mock
def test_each_followed_company_has_its_newest_filing() -> None:
    mock_sec([("a-1", "10-Q", date(2026, 11, 2), ""), ("a-2", "8-K", TODAY, "2.02")])

    result = make_provider().fetch_last_filings(["MSFT", "SPY"], NOW)

    msft, fund = result.items
    assert msft.filing is not None
    assert (msft.symbol, msft.filing.form, msft.filing.filed) == ("MSFT", "8-K", TODAY)
    assert msft.filing.url == f"{ARCHIVE}{MSFT}/a2/a-2-index.htm"
    # The SEC has no filer called SPY in this list: known to be empty, not unread.
    assert (fund.symbol, fund.filing) == ("SPY", None)
    assert result.not_loaded == []


@respx.mock
def test_last_filings_are_read_again_after_an_hour() -> None:
    cache = InMemoryProviderCache()
    provider = make_provider(cache)
    mock_sec([])
    assert provider.fetch_last_filings(["MSFT"], NOW).items[0].filing is None
    mock_sec([("a-1", "8-K", TODAY, "")])

    soon = provider.fetch_last_filings(["MSFT"], NOW + timedelta(minutes=59))
    later = provider.fetch_last_filings(["MSFT"], NOW + timedelta(minutes=61))

    assert soon.items[0].filing is None
    assert later.items[0].filing is not None


@respx.mock
def test_reading_last_filings_does_not_hide_later_ones_from_a_run() -> None:
    provider = make_provider(InMemoryProviderCache())
    mock_sec([])
    provider.fetch_last_filings(["MSFT"], NOW)
    mock_sec([("a-1", "8-K", TODAY, "")])

    later = NOW + timedelta(hours=8)

    assert len(provider.fetch_filing_evidence("MSFT", later, later, 30).items) == 1


@respx.mock
def test_a_company_the_sec_did_not_answer_for_is_named() -> None:
    mock_sec([("a-1", "8-K", TODAY, "")])
    respx.get(SUBMISSIONS_URL.format(cik=XOM)).mock(return_value=httpx.Response(500))
    cache = InMemoryProviderCache()

    result = make_provider(cache).fetch_last_filings(["MSFT", "XOM"], NOW)

    assert [i.symbol for i in result.items] == ["MSFT"]
    assert result.not_loaded == ["XOM"]

    mock_sec([("a-1", "8-K", TODAY, "")])
    assert make_provider(cache).fetch_last_filings(["XOM"], NOW).not_loaded == []


@respx.mock
def test_last_filings_take_at_most_half_the_sec_requests() -> None:
    mock_sec([("a-1", "8-K", TODAY, "")])
    provider = make_provider(form4_limiter=RateLimiter(1, 1000.0, max_wait_seconds=0))

    result = provider.fetch_last_filings(["MSFT", "XOM"], NOW)

    assert (len(result.items), len(result.not_loaded)) == (1, 1)
