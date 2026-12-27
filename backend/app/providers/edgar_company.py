"""SEC EDGAR data for the company page and the watchlist.

Research runs do not use this module. It shares their revenue and net income rules, so
the page and a run never disagree about a year.
"""

import math
import time
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import httpx
from defusedxml import ElementTree
from defusedxml.common import DefusedXmlException

from app.domain.company import (
    CompanyFiling,
    CompanyFilings,
    CompanyFinancials,
    CompanyInsiders,
    FinancialYear,
    InsiderLine,
    LatestQuarter,
    QuarterFigures,
)
from app.domain.errors import VantageError
from app.domain.watchlist import LastFiling, WatchedFiling, WatchlistFilings
from app.providers.cache import ProviderCache
from app.providers.edgar import (
    ANNUAL_FORMS,
    ANNUAL_MAX_DAYS,
    ANNUAL_MIN_DAYS,
    BANK_REVENUE_CONCEPTS,
    COMMON_PROFIT_CONCEPT,
    COMPANYFACTS_URL,
    EDGAR_LIMITER,
    ERROR_CODE,
    FILING_FORMS,
    FORMER_CIKS,
    FUNDAMENTALS_STALE_AFTER_DAYS,
    INSIDER_FORMS,
    MESSAGES,
    NET_INCOME_CONCEPT,
    OUTSIDE_SHARE_CONCEPTS,
    OUTSIDE_SHARE_MEMORY,
    RENT_CONCEPT,
    REVENUE_CONCEPTS,
    SUBMISSIONS_URL,
    TOTAL_PROFIT_CONCEPT,
    EdgarProvider,
    Fact,
    Row,
    Stated,
    find_text,
    form4_url,
    index_url,
    is_annual,
    is_whole_revenue,
    lasts,
    latest_by_end,
    own_net_income,
    read_fact,
    reduce_rows,
    select_revenue,
)
from app.providers.http import ProviderHttpError, RateLimiter, fail

FILINGS_DAYS = 365
INSIDER_DAYS = 90
FORM4_MAX = 40
INSIDER_BUDGET_SECONDS = 12.0
# Half of the SEC requests a second, so a page view cannot starve a research run.
FORM4_LIMITER = RateLimiter(4, 1.0, max_wait_seconds=INSIDER_BUDGET_SECONDS)
MARKET_TRADES = ("P", "S")
LAST_FILINGS_KEPT = timedelta(hours=1)

YEARS_SHOWN = 5
QUARTER_FORMS = ("10-Q", "10-Q/A")
# Some retailers and food companies have quarters of 12 or 16 weeks.
QUARTER_MIN_DAYS, QUARTER_MAX_DAYS = 75, 120
FOREIGN_FORMS = ("20-F", "20-F/A", "40-F", "40-F/A")

OPERATING_INCOME = "OperatingIncomeLoss"
OPERATING_CASH_FLOW_CONCEPTS = (
    "NetCashProvidedByUsedInOperatingActivities",
    "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
)
EPS_CONCEPTS = ("EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted")
CAPITAL_SPENDING_CONCEPTS = (
    "PaymentsToAcquirePropertyPlantAndEquipment",
    "PaymentsToAcquireProductiveAssets",
)
EQUITY_CONCEPTS = ("StockholdersEquity", "PartnersCapital")
TOTAL_EQUITY = "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"
OUTSIDE_EQUITY = "MinorityInterest"
CASH = "CashAndCashEquivalentsAtCarryingValue"
CASH_WITH_RESTRICTED = "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"
CONCEPTS = (
    *REVENUE_CONCEPTS,
    *BANK_REVENUE_CONCEPTS,
    RENT_CONCEPT,
    NET_INCOME_CONCEPT,
    TOTAL_PROFIT_CONCEPT,
    *OUTSIDE_SHARE_CONCEPTS,
    COMMON_PROFIT_CONCEPT,
    "GrossProfit",
    OPERATING_INCOME,
    *OPERATING_CASH_FLOW_CONCEPTS,
    *EPS_CONCEPTS,
    *CAPITAL_SPENDING_CONCEPTS,
    "Assets",
    *EQUITY_CONCEPTS,
    TOTAL_EQUITY,
    OUTSIDE_EQUITY,
    CASH,
    CASH_WITH_RESTRICTED,
)

_NY = ZoneInfo("America/New_York")

Facts = dict[str, list[Fact]]


class EdgarCompanyProvider(EdgarProvider):
    def __init__(
        self,
        user_agent: str,
        cache: ProviderCache,
        *,
        timeout_seconds: float,
        transport: httpx.BaseTransport | None = None,
        sleep: Callable[[float], None] = time.sleep,
        limiter: RateLimiter = EDGAR_LIMITER,
        form4_limiter: RateLimiter = FORM4_LIMITER,
    ) -> None:
        super().__init__(
            user_agent,
            cache,
            timeout_seconds=timeout_seconds,
            transport=transport,
            sleep=sleep,
            limiter=limiter,
        )
        self._form4_limiter = form4_limiter

    def __repr__(self) -> str:
        return "EdgarCompanyProvider()"

    def fetch_financials(self, symbol: str, now: datetime) -> CompanyFinancials:
        now, today = now.astimezone(UTC), now.astimezone(_NY).date()
        try:
            deadline = self._http.deadline()
            cik = self._cik(symbol, now, deadline)
            key = f"company-financials:v1:{cik}"
            body = self._cache_get(key, today)
            if not isinstance(body, dict):
                facts: Facts = {}
                foreign = False
                for _, payload in self._registrations(cik, COMPANYFACTS_URL, deadline):
                    _collect(payload, facts)
                    foreign = foreign or _has_foreign_forms(payload)
                rows = self._filing_rows(cik, today, deadline)
                body = _financials(facts, foreign, today, rows)
                body["retrieved_at"] = now.isoformat()
                self._cache_put(key, today, body, now)
        except ProviderHttpError as err:
            raise fail(ERROR_CODE, MESSAGES, err) from None
        return CompanyFinancials.model_validate(
            {**body, "symbol": symbol.strip().upper(), "provider": self.name}
        )

    def fetch_filings(self, symbol: str, now: datetime) -> CompanyFilings:
        now, today = now.astimezone(UTC), now.astimezone(_NY).date()
        since = today - timedelta(days=FILINGS_DAYS)
        try:
            deadline = self._http.deadline()
            rows = self._filing_rows(self._cik(symbol, now, deadline), today, deadline)
        except ProviderHttpError as err:
            raise fail(ERROR_CODE, MESSAGES, err) from None
        return CompanyFilings(
            symbol=symbol.strip().upper(),
            provider=self.name,
            retrieved_at=now,
            since=since,
            items=[
                CompanyFiling(
                    filed=date.fromisoformat(row["filingDate"]),
                    form=row["form"],
                    item_codes=[
                        c for c in row["items"].replace(" ", "").split(",") if c
                    ],
                    url=index_url(cik, row["accessionNumber"]),
                )
                for cik, row in _since(rows, FILING_FORMS, since)
            ],
        )

    def fetch_insiders(self, symbol: str, now: datetime) -> CompanyInsiders:
        now, today = now.astimezone(UTC), now.astimezone(_NY).date()
        since = today - timedelta(days=INSIDER_DAYS)
        try:
            deadline = self._http.deadline(INSIDER_BUDGET_SECONDS)
            company = self._cik(symbol, now, deadline)
            rows = self._filing_rows(company, today, deadline)
        except ProviderHttpError as err:
            raise fail(ERROR_CODE, MESSAGES, err) from None
        filings = _since(rows, INSIDER_FORMS, since)
        documents = {
            row["accessionNumber"]: self._cache_get(
                _form4_key(row), date.fromisoformat(row["filingDate"])
            )
            for _, row in filings
        }
        missing = [f for f in filings if documents[f[1]["accessionNumber"]] is None]

        def download(filing: tuple[int, Row]) -> tuple[str, dict[str, Any] | None]:
            cik, row = filing
            return row["accessionNumber"], self._download_form4(cik, row, now, deadline)

        with ThreadPoolExecutor(max_workers=4) as pool:
            documents.update(pool.map(download, missing[:FORM4_MAX]))

        # The SEC also lists the forms a company files as a shareholder of others.
        own = {company, FORMER_CIKS.get(company), None}
        loaded = []
        others = 0
        for cik, row in filings:
            document = documents[row["accessionNumber"]]
            if document is None:
                continue
            if document["issuer"] in own:
                loaded.append((cik, row, document))
            else:
                others += 1
        return CompanyInsiders(
            symbol=symbol.strip().upper(),
            provider=self.name,
            retrieved_at=now,
            since=since,
            lines=[
                InsiderLine(
                    filed=date.fromisoformat(row["filingDate"]),
                    form=row["form"],
                    person=document["person"],
                    other_people=document["other_people"],
                    role=document["role"],
                    url=index_url(cik, row["accessionNumber"]),
                    **line,
                )
                for cik, row, document in loaded
                for line in document["lines"]
            ],
            filings_total=len(filings) - others,
            filings_without_share_lines=sum(not d["lines"] for _, _, d in loaded),
            filings_not_loaded=len(filings) - others - len(loaded),
        )

    def fetch_last_filings(self, symbols: list[str], now: datetime) -> WatchlistFilings:
        """The newest filing of each company, read at most once an hour."""
        now, today = now.astimezone(UTC), now.astimezone(_NY).date()
        try:
            deadline = self._http.deadline(INSIDER_BUDGET_SECONDS)
            tickers = self._ticker_map(today, now, deadline)
        except ProviderHttpError as err:
            raise fail(ERROR_CODE, MESSAGES, err) from None

        def read(symbol: str) -> WatchedFiling | None:
            entry = tickers.get(symbol.replace(".", "-"))
            if entry is None:
                return WatchedFiling(symbol=symbol, filing=None)
            key = f"last-filing:v1:{entry[0]}"
            kept = self._cache_get(key, today)
            if (
                not isinstance(kept, dict)
                or now - datetime.fromisoformat(kept["read_at"]) > LAST_FILINGS_KEPT
            ):
                try:
                    self._form4_limiter.acquire(deadline - self._http.deadline(0))
                    rows = self._filing_rows(entry[0], today, deadline)
                except ProviderHttpError:
                    return None
                since = today - timedelta(days=FILINGS_DAYS)
                newest = next(iter(_since(rows, FILING_FORMS, since)), None)
                kept = {"read_at": now.isoformat(), "filing": None}
                if newest is not None:
                    cik, row = newest
                    kept["filing"] = {
                        "form": row["form"],
                        "filed": row["filingDate"],
                        "url": index_url(cik, row["accessionNumber"]),
                    }
                self._cache_put(key, today, kept, now)
            filing = kept["filing"]
            return WatchedFiling(
                symbol=symbol,
                filing=LastFiling.model_validate(filing) if filing else None,
            )

        with ThreadPoolExecutor(max_workers=4) as pool:
            answers = list(pool.map(read, symbols))
        return WatchlistFilings(
            provider=self.name,
            retrieved_at=now,
            items=[a for a in answers if a is not None],
            not_loaded=[s for s, a in zip(symbols, answers, strict=True) if a is None],
        )

    def _download_form4(
        self, cik: int, row: Row, now: datetime, deadline: float
    ) -> dict[str, Any] | None:
        """One Form 4, or None when it could not be read in time."""
        url = form4_url(cik, row)
        if url is None:
            return None
        try:
            self._form4_limiter.acquire(deadline - self._http.deadline(0))
            document = _read_form4(self._http.get_text(url, deadline=deadline))
        except ProviderHttpError:
            return None
        if document is not None:
            filed = date.fromisoformat(row["filingDate"])
            self._cache_put(_form4_key(row), filed, document, now, immutable=True)
        return document

    def _filing_rows(
        self, cik: int, today: date, deadline: float
    ) -> list[tuple[int, Row]]:
        """Filings of the last year or so, each with the registration it is under.

        Not cached. The cache a run reads holds one list a day, so a page opened in the
        morning would hide that day's filings from a run in the evening.
        """
        rows: dict[str, tuple[int, Row]] = {}
        for registration, payload in self._registrations(
            cik, SUBMISSIONS_URL, deadline
        ):
            for row in reduce_rows(payload, today):
                rows.setdefault(row["accessionNumber"], (registration, row))
        return list(rows.values())

    def _cik(self, symbol: str, now: datetime, deadline: float) -> int:
        tickers = self._ticker_map(now.astimezone(_NY).date(), now, deadline)
        entry = tickers.get(symbol.strip().upper().replace(".", "-"))
        if entry is None:
            raise VantageError(
                code="NOT_FOUND", safe_message="The SEC has no filer with this symbol."
            )
        return entry[0]


# -------------------------------------------------------------------- financials


def _collect(payload: dict[str, Any], facts: Facts) -> None:
    taxonomies = payload.get("facts")
    gaap = taxonomies.get("us-gaap") if isinstance(taxonomies, dict) else None
    if not isinstance(gaap, dict):
        return
    for concept in CONCEPTS:
        node = gaap.get(concept)
        units = node.get("units") if isinstance(node, dict) else None
        unit = "USD/shares" if concept in EPS_CONCEPTS else "USD"
        rows = units.get(unit) if isinstance(units, dict) else None
        if isinstance(rows, list):
            facts.setdefault(concept, []).extend(
                fact for raw in rows if (fact := read_fact(raw)) is not None
            )


def _has_foreign_forms(payload: dict[str, Any]) -> bool:
    taxonomies = payload.get("facts")
    return isinstance(taxonomies, dict) and any(
        isinstance(raw, dict) and raw.get("form") in FOREIGN_FORMS
        for concepts in taxonomies.values()
        for node in concepts.values()
        for rows in node.get("units", {}).values()
        for raw in rows
    )


def _financials(
    facts: Facts, foreign: bool, today: date, rows: list[tuple[int, Row]]
) -> dict[str, Any]:
    yearly = _select(
        facts,
        lambda f: (
            is_annual(f)
            or (f.start is None and f.form in ANNUAL_FORMS and f.fiscal_period == "FY")
        ),
    )
    years = _years(yearly)
    quarter = _latest_quarter(facts, yearly)
    status = "available"
    if not years and quarter is None:
        status = "foreign_format" if foreign else "none_reported"
    newest_report = max(
        (row["filingDate"] for _, row in rows if row["form"] in ("10-K", "10-Q")),
        default="",
    )
    in_data = max((f.filed for by_end in facts.values() for f in by_end), default=None)
    trails = in_data is not None and newest_report > in_data.isoformat()
    if trails or (
        years and quarter and quarter.current.period_end <= years[-1].period_end
    ):
        quarter = None
    age = (today - years[-1].period_end).days if years else 0
    return {
        "status": status,
        "stale": age > FUNDAMENTALS_STALE_AFTER_DAYS,
        "cash_includes_restricted": bool(years)
        and _newest(yearly, (CASH, CASH_WITH_RESTRICTED))[0] == CASH_WITH_RESTRICTED,
        "years": [year.model_dump(mode="json") for year in years],
        "latest_quarter": quarter.model_dump(mode="json") if quarter else None,
        "newer_report_filed": newest_report if trails else None,
    }


def _select(facts: Facts, keep: Callable[[Fact], bool]) -> Stated:
    return {c: latest_by_end(f for f in rows if keep(f)) for c, rows in facts.items()}


def _newest(
    stated: Stated, concepts: Iterable[str]
) -> tuple[str | None, dict[date, Fact]]:
    """One definition for a line: the one used most recently, else the first."""
    reported = [(c, by_end) for c in concepts if (by_end := stated.get(c))]
    concept, by_end = max(reported, key=lambda c: max(c[1]), default=(None, {}))
    return concept, _filled(by_end, [other for _, other in reported])


def _filled(
    by_end: dict[date, Fact], others: Iterable[dict[date, Fact]]
) -> dict[date, Fact]:
    """Add years from another label that agrees in every year both of them cover."""
    filled = dict(by_end)
    for other in others:
        shared = by_end.keys() & other.keys()
        if shared and all(by_end[end].val == other[end].val for end in shared):
            filled = {**other, **filled}
    return filled


def _value(by_end: dict[date, Fact], end: date) -> float | None:
    fact = by_end.get(end)
    return fact.val if fact is not None else None


def _whole_revenue(stated: Stated) -> dict[date, Fact]:
    concept, by_end = select_revenue(stated) or ("", {})
    whole = {
        end: fact
        for end, fact in by_end.items()
        if is_whole_revenue(stated, concept, fact)
    }
    return _filled(whole, [stated.get(c, {}) for c in REVENUE_CONCEPTS])


def _years(stated: Stated) -> list[FinancialYear]:
    revenue = _whole_revenue(stated)
    _, cash_flow = _newest(stated, OPERATING_CASH_FLOW_CONCEPTS)
    periods = [
        revenue,
        stated.get(NET_INCOME_CONCEPT, {}),
        stated.get(TOTAL_PROFIT_CONCEPT, {}),
        cash_flow,
    ]
    ends: list[date] = []
    for end in sorted({end for by_end in periods for end in by_end}, reverse=True):
        # Two labels can date the same year a day apart.
        if not ends or (ends[-1] - end).days >= ANNUAL_MIN_DAYS:
            ends.append(end)
    ends = sorted(ends[:YEARS_SHOWN])

    _, eps = _newest(stated, EPS_CONCEPTS)
    # A share split restates earlier years only in the newest 10-K, so older filings
    # would put figures on two share counts side by side.
    newest_filing = eps[max(eps)].filed if eps else None
    eps = {end: fact for end, fact in eps.items() if fact.filed == newest_filing}
    _, capital_spending = _newest(stated, CAPITAL_SPENDING_CONCEPTS)
    _, cash = _newest(stated, (CASH, CASH_WITH_RESTRICTED))
    equity = _equity(stated)

    def year(end: date) -> FinancialYear:
        sales = _value(revenue, end)
        return FinancialYear(
            period_end=end,
            filed=max(by_end[end].filed for by_end in periods if end in by_end),
            revenue=sales,
            gross_profit=_value(stated.get("GrossProfit", {}), end),
            operating_income=_value(stated.get(OPERATING_INCOME, {}), end),
            net_income=own_net_income(stated, end, sales),
            diluted_eps=_value(eps, end),
            operating_cash_flow=_value(cash_flow, end),
            capital_spending=_value(capital_spending, end),
            total_assets=_value(stated.get("Assets", {}), end),
            equity=equity(end),
            cash=_value(cash, end),
        )

    return [year(end) for end in ends]


def _equity(stated: Stated) -> Callable[[date], float | None]:
    """The equity of the company's own shareholders.

    Some companies state only a total that includes the part of its subsidiaries owned by
    others; that part is taken off. The year is empty when the part was stated in the
    last five years but not for this one, as with net income.
    """
    concept, by_end = _newest(stated, (*EQUITY_CONCEPTS, TOTAL_EQUITY))
    outside = stated.get(OUTSIDE_EQUITY, {})

    def equity(end: date) -> float | None:
        total = _value(by_end, end)
        recent = any(end - OUTSIDE_SHARE_MEMORY <= e <= end for e in outside)
        if concept != TOTAL_EQUITY or total is None or not recent:
            return total
        part = _value(outside, end)
        return total - part if part is not None else None

    return equity


def _latest_quarter(facts: Facts, yearly: Stated) -> LatestQuarter | None:
    flows = (*REVENUE_CONCEPTS, NET_INCOME_CONCEPT, TOTAL_PROFIT_CONCEPT)

    def is_quarter(fact: Fact) -> bool:
        return fact.form in QUARTER_FORMS and lasts(
            fact, QUARTER_MIN_DAYS, QUARTER_MAX_DAYS
        )

    quarters = [
        (f.end, f.filed) for c in flows for f in facts.get(c, []) if is_quarter(f)
    ]
    if not quarters:
        return None
    end, filed = max(quarters)
    stated = _select(facts, lambda f: is_quarter(f) and f.filed == filed)
    for concept in OUTSIDE_SHARE_CONCEPTS:
        # The net income rule looks back five years for an outside share.
        stated[concept] = {**yearly.get(concept, {}), **stated.get(concept, {})}
    revenue = _whole_revenue(stated)
    _, eps = _newest(stated, EPS_CONCEPTS)

    def figures(period_end: date) -> QuarterFigures:
        sales = _value(revenue, period_end)
        return QuarterFigures(
            period_end=period_end,
            revenue=sales,
            operating_income=_value(stated.get(OPERATING_INCOME, {}), period_end),
            net_income=own_net_income(stated, period_end, sales),
            diluted_eps=_value(eps, period_end),
        )

    earlier = [
        e
        for c in flows
        for e in stated.get(c, {})
        if timedelta(ANNUAL_MIN_DAYS) <= end - e <= timedelta(ANNUAL_MAX_DAYS)
    ]
    return LatestQuarter(
        filed=filed,
        current=figures(end),
        year_earlier=figures(max(earlier)) if earlier else None,
    )


# --------------------------------------------------------- filings and insiders


def _since(
    rows: list[tuple[int, Row]], forms: tuple[str, ...], since: date
) -> list[tuple[int, Row]]:
    """The rows of these forms filed since a date, newest first."""
    wanted = [
        (cik, row)
        for cik, row in rows
        if row["form"] in forms and row["filingDate"] >= since.isoformat()
    ]
    return sorted(
        wanted,
        key=lambda r: (r[1]["filingDate"], r[1]["acceptanceDateTime"]),
        reverse=True,
    )


def _form4_key(row: Row) -> str:
    # Not `form4:`, which holds only the first line's code and direction for runs.
    return f"form4:v2:{row['accessionNumber']}"


def _read_form4(text: str) -> dict[str, Any] | None:
    """Who filed and their share lines; None when the document is unreadable."""
    try:
        root = ElementTree.fromstring(text)
    except (ElementTree.ParseError, DefusedXmlException, ValueError):
        return None
    owners = root.findall("reportingOwner")
    if not owners:
        return None
    planned = _is_true(find_text(root, "aff10b5One"))
    grouped: dict[tuple[str | None, str | None], list[Any]] = {}
    for node in root.findall("nonDerivativeTable/nonDerivativeTransaction"):
        code = find_text(node, "transactionCoding/transactionCode")
        flag = find_text(
            node, "transactionAmounts/transactionAcquiredDisposedCode/value"
        )
        direction = {"A": "acquired", "D": "disposed"}.get(flag or "")
        grouped.setdefault((code, direction), []).append(node)
    person = find_text(owners[0], "reportingOwnerId/rptOwnerName")
    issuer = find_text(root, "issuer/issuerCik") or ""
    return {
        "issuer": int(issuer) if issuer.isdecimal() else None,
        "person": " ".join(person.split()) if person else None,
        "other_people": len(owners) - 1,
        "role": _role(owners[0]),
        "lines": [
            {
                "code": code,
                "direction": direction,
                "planned": planned and code in MARKET_TRADES,
                **_totals(nodes),
            }
            for (code, direction), nodes in grouped.items()
        ],
    }


def _totals(nodes: list[Any]) -> dict[str, Any]:
    amounts = "transactionAmounts/"
    shares = [_amount(n, f"{amounts}transactionShares/value") for n in nodes]
    prices = [_amount(n, f"{amounts}transactionPricePerShare/value") for n in nodes]
    # One missing number makes the total unknown, not smaller.
    total = sum(s for s in shares if s) if all(shares) else None
    value = None
    if total and all(prices):
        value = sum(s * p for s, p in zip(shares, prices, strict=True) if s and p)
    return {
        "traded": max(
            (d for n in nodes if (d := _day(find_text(n, "transactionDate/value")))),
            default=None,
        ),
        "shares": total,
        "average_price": value / total if value and total else None,
        "value": value,
    }


def _role(owner: Any) -> str | None:
    base = "reportingOwnerRelationship/"
    title = find_text(owner, f"{base}officerTitle")
    if title:
        return " ".join(title.split())
    if _is_true(find_text(owner, f"{base}isDirector")):
        return "Director"
    if _is_true(find_text(owner, f"{base}isTenPercentOwner")):
        return "10% owner"
    return find_text(owner, f"{base}otherText")


def _is_true(text: str | None) -> bool:
    return text in ("1", "true")


def _day(text: str | None) -> str | None:
    """An ISO date; some filers add a time zone, as in 2026-12-14-05:00."""
    try:
        return date.fromisoformat((text or "")[:10]).isoformat()
    except ValueError:
        return None


def _amount(node: Any, path: str) -> float | None:
    """A positive number. Gifts state a price of 0, which is no price."""
    try:
        number = float(find_text(node, path) or "")
    except ValueError:
        return None
    return number if math.isfinite(number) and number > 0 else None
