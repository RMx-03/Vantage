"""SEC EDGAR filings and Form 4 insider-transaction provider.

The configured User-Agent travels only in the request header. It is held by the HTTP
client and appears in no attribute, repr, message, cache payload or log line. The cache
holds reduced data only: the ticker map, a few submissions fields and Form 4 parse
fields. It never holds a raw document.
"""

import math
import re
import time
from collections.abc import Callable, Iterable, Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, replace
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import httpx
from defusedxml import ElementTree
from defusedxml.common import DefusedXmlException

from app.domain.research import (
    ComponentQuality,
    EvidenceDetails,
    FilingsSnapshot,
    FundamentalsSnapshot,
    NewsItem,
)
from app.providers.cache import ProviderCache, cache_get_safely, cache_put_safely
from app.providers.http import ProviderHttp, ProviderHttpError, RateLimiter, fail

EDGAR_LIMITER = RateLimiter(8, 1.0)

TICKERS_URL = "https://www.sec.gov/files/company_tickers.json"
SUBMISSIONS_URL = "https://data.sec.gov/submissions/CIK{cik:010d}.json"
ARCHIVE_URL = "https://www.sec.gov/Archives/edgar/data/{cik}/{folder}/{name}"
COMPANYFACTS_URL = "https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json"

FILING_FORMS = ("8-K", "8-K/A", "10-Q", "10-Q/A", "10-K", "10-K/A")
INSIDER_FORMS = ("4", "4/A")
INSIDER_LOOKBACK_DAYS = 90
FORM4_FETCH_LIMIT = 10
SUBMISSIONS_KEEP_DAYS = 400

REVENUE_CONCEPTS = (
    "Revenues",
    # Banks' net revenue; MS, GS and WFC stopped tagging Revenues years ago.
    "RevenuesNetOfInterestExpense",
    "RevenueFromContractWithCustomerExcludingAssessedTax",
    "SalesRevenueNet",
    "RevenueFromContractWithCustomerIncludingAssessedTax",
)
# A bank's revenue, when it states both. Its other revenue concepts often hold only the
# fees: Huntington's $1.6B of $8.2B.
BANK_REVENUE_CONCEPTS = ("InterestIncomeExpenseNet", "NoninterestIncome")
# Rent is not a contract with a customer, so a landlord's contract revenue can be only
# its fees: Camden Property's $13M beside $1.6B of rent.
RENT_CONCEPT = "OperatingLeaseLeaseIncome"
NET_INCOME_CONCEPT = "NetIncomeLoss"
# About 1 in 12 large companies (Ford, Broadcom, Mastercard) states only the profit
# that includes the part owed to outside shareholders of its subsidiaries.
TOTAL_PROFIT_CONCEPT = "ProfitLoss"
OUTSIDE_SHARE_CONCEPTS = (
    "NetIncomeLossAttributableToNoncontrollingInterest",
    "NetIncomeLossAttributableToRedeemableNoncontrollingInterest",
    "NetIncomeLossAttributableToNonredeemableNoncontrollingInterest",
)
COMMON_PROFIT_CONCEPT = "NetIncomeLossAvailableToCommonStockholdersBasic"
OUTSIDE_SHARE_MEMORY = timedelta(days=5 * 366)
# A company that moved to a new SEC registration leaves its earlier 10-Ks behind.
# shortcut: added by hand, since the SEC does not link the two; add a company when its
# annual figures vanish while it keeps filing 10-Qs.
FORMER_CIKS = {2115436: 34088}  # Exxon Mobil, July 2026
ANNUAL_FORMS = ("10-K", "10-K/A")
ANNUAL_MIN_DAYS = 350
ANNUAL_MAX_DAYS = 380
# A 10-K period end is about 15 months old just before the next one is due; 18 months
# leaves room for late filers, so anything older means a year of filings is missing.
FUNDAMENTALS_STALE_AFTER_DAYS = 548
_FACT_KEYS = ("start", "end", "val", "form", "fp", "filed")

ERROR_CODE = "FILINGS_PROVIDER_FAILED"
MESSAGES = {
    "auth": "SEC EDGAR refused the request; check SEC_USER_AGENT.",
    "rate_limited": "SEC EDGAR rate limit was reached.",
    "unavailable": "SEC filings could not be retrieved.",
    "rejected": "SEC filings could not be retrieved.",
    "not_found": "SEC filings could not be retrieved.",
    "malformed": "SEC filings could not be retrieved.",
}

_NY = ZoneInfo("America/New_York")
_XSL_PREFIX = re.compile(r"^xslF345X\d\d/")
_ROW_KEYS = (
    "accessionNumber",
    "filingDate",
    "acceptanceDateTime",
    "form",
    "items",
    "primaryDocument",
)
_OWNER_MAX = 120

Row = dict[str, str]


class EdgarProvider:
    name: str = "edgar"

    def __init__(
        self,
        user_agent: str,
        cache: ProviderCache,
        *,
        timeout_seconds: float,
        transport: httpx.BaseTransport | None = None,
        sleep: Callable[[float], None] = time.sleep,
        limiter: RateLimiter = EDGAR_LIMITER,
    ) -> None:
        self._cache = cache
        self._http = ProviderHttp(
            timeout_seconds=timeout_seconds,
            limiter=limiter,
            headers={"User-Agent": user_agent},
            transport=transport,
            sleep=sleep,
        )

    def __repr__(self) -> str:
        return "EdgarProvider()"

    # ------------------------------------------------------------------ cache

    def _cache_get(self, key: str, valid_for: date) -> Any | None:
        entry = cache_get_safely(self._cache, self.name, key, valid_for)
        return entry.payload if entry is not None else None

    def _cache_put(
        self,
        key: str,
        valid_for: date,
        payload: Any,
        retrieved_at: datetime,
        *,
        immutable: bool = False,
    ) -> None:
        cache_put_safely(
            self._cache,
            self.name,
            key,
            valid_for,
            payload,
            retrieved_at,
            immutable=immutable,
        )

    # ------------------------------------------------------------------ fetch

    def fetch_filing_evidence(
        self,
        symbol: str,
        cutoff: datetime,
        retrieved_at: datetime,
        lookback_days: int,
    ) -> FilingsSnapshot:
        primary = symbol.strip().upper()
        cutoff_utc = cutoff.astimezone(UTC)
        retrieved_utc = retrieved_at.astimezone(UTC)
        cutoff_date = cutoff_utc.astimezone(_NY).date()
        base: dict[str, Any] = {
            "symbol": primary,
            "provider": self.name,
            "retrieved_at": retrieved_utc,
            "coverage_start": cutoff_utc - timedelta(days=INSIDER_LOOKBACK_DAYS),
            "coverage_end": cutoff_utc,
        }
        missing = FilingsSnapshot(
            **base,
            quality=ComponentQuality.MISSING,
            error_code="NO_SEC_FILER_RECORD",
            items=[],
        )

        try:
            deadline = self._http.deadline()
            # Keyed by retrieval date, as the fundamentals path keys it, so a run
            # downloads the ticker map once however far its cutoff trails.
            tickers = self._ticker_map(
                retrieved_utc.astimezone(_NY).date(), retrieved_utc, deadline
            )
            entry = tickers.get(primary.replace(".", "-"))
            if entry is None:
                found = False
                cik, title = 0, ""
            else:
                found = True
                cik, title = entry
            submissions = None
            if found:
                submissions = self._submissions(
                    cik, cutoff_utc, cutoff_date, retrieved_utc, deadline
                )
        except ProviderHttpError as err:
            raise fail(ERROR_CODE, MESSAGES, err) from None
        if not found or submissions is None:
            return missing

        rows: list[Row] = submissions["filings"]
        filings = self._filing_items(
            rows, cik, cutoff_utc, cutoff_date, retrieved_utc, lookback_days
        )
        insiders = self._insider_items(rows, cik, cutoff_utc, retrieved_utc, deadline)
        all_items = sorted(
            [*filings, *insiders],
            key=lambda i: (i.event_time or cutoff_utc, i.evidence_id),
            reverse=True,
        )
        return FilingsSnapshot(
            **base,
            quality=ComponentQuality.FRESH,
            items=all_items,
            cik=f"{cik:010d}",
            company_name=submissions["name"] or title or None,
            sic_code=submissions["sic"],
            insider_filing_count=len(insiders),
        )

    def _ticker_map(
        self, valid_for: date, retrieved_at: datetime, deadline: float
    ) -> dict[str, tuple[int, str]]:
        cached = self._cache_get("company_tickers", valid_for)
        if isinstance(cached, dict):
            return {
                k: (v[0], v[1])
                for k, v in cached.items()
                if isinstance(v, list) and len(v) == 2
            }
        payload = self._http.get_json(TICKERS_URL, deadline=deadline)
        if not isinstance(payload, dict):
            raise ProviderHttpError("malformed")
        reduced: dict[str, list[Any]] = {}
        for raw in payload.values():
            if not isinstance(raw, dict):
                continue
            cik, ticker, title = raw.get("cik_str"), raw.get("ticker"), raw.get("title")
            if isinstance(cik, bool) or not isinstance(cik, int):
                continue
            if not isinstance(ticker, str) or not ticker.strip():
                continue
            reduced.setdefault(
                ticker.strip().upper(), [cik, title if isinstance(title, str) else ""]
            )
        if not reduced:
            raise ProviderHttpError("malformed")
        self._cache_put("company_tickers", valid_for, reduced, retrieved_at)
        return {k: (v[0], v[1]) for k, v in reduced.items()}

    def _submissions(
        self,
        cik: int,
        cutoff_utc: datetime,
        cutoff_date: date,
        retrieved_at: datetime,
        deadline: float,
    ) -> dict[str, Any] | None:
        key = f"submissions:{cik}"
        cached = self._cache_get(key, cutoff_date)
        if isinstance(cached, dict) and isinstance(cached.get("filings"), list):
            return cached
        try:
            payload = self._http.get_json(
                SUBMISSIONS_URL.format(cik=cik), deadline=deadline
            )
        except ProviderHttpError as err:
            if err.kind == "not_found":
                return None
            raise
        if not isinstance(payload, dict):
            raise ProviderHttpError("malformed")
        reduced = {
            "name": _text(payload.get("name")),
            "sic": _text(payload.get("sic")),
            "filings": reduce_rows(payload, cutoff_date),
        }
        self._cache_put(key, cutoff_date, reduced, retrieved_at)
        return reduced

    # ------------------------------------------------------------ fundamentals

    def fetch_fundamentals(
        self, symbol: str, retrieved_at: datetime, *, cutoff: datetime | None = None
    ) -> FundamentalsSnapshot:
        primary = symbol.strip().upper()
        retrieved_utc = retrieved_at.astimezone(UTC)
        valid_for = retrieved_utc.astimezone(_NY).date()
        base: dict[str, Any] = {
            "symbol": primary,
            "provider": self.name,
            "retrieved_at": retrieved_utc,
        }
        try:
            deadline = self._http.deadline()
            tickers = self._ticker_map(valid_for, retrieved_utc, deadline)
            entry = tickers.get(primary.replace(".", "-"))
            facts = None
            if entry is not None:
                facts = self._company_facts(
                    entry[0], valid_for, retrieved_utc, deadline
                )
        except ProviderHttpError as err:
            raise fail(ERROR_CODE, MESSAGES, err) from None
        if entry is None:
            return FundamentalsSnapshot(
                **base,
                quality=ComponentQuality.MISSING,
                error_code="NO_SEC_FILER_RECORD",
            )
        filed_by = cutoff.astimezone(_NY).date() if cutoff is not None else None
        selected = _select_fundamentals(facts, filed_by) if facts is not None else None
        if selected is None:
            return FundamentalsSnapshot(
                **base,
                quality=ComponentQuality.MISSING,
                error_code="FUNDAMENTALS_UNAVAILABLE",
            )
        complete = (
            selected["prior_revenue"] is not None and selected["net_income"] is not None
        )
        age_days = ((filed_by or valid_for) - selected["period_end"]).days
        if age_days > FUNDAMENTALS_STALE_AFTER_DAYS:
            quality = ComponentQuality.STALE
        else:
            quality = ComponentQuality.FRESH if complete else ComponentQuality.PARTIAL
        return FundamentalsSnapshot(
            **base,
            quality=quality,
            **selected,
        )

    def _company_facts(
        self, cik: int, valid_for: date, retrieved_at: datetime, deadline: float
    ) -> dict[str, list[dict[str, Any]]] | None:
        key = f"companyfacts:v5:{cik}"  # v5: adds rent
        cached = self._cache_get(key, valid_for)
        if isinstance(cached, dict):
            return cached
        found = False
        reduced: dict[str, list[dict[str, Any]]] = {}
        for _, payload in self._registrations(cik, COMPANYFACTS_URL, deadline):
            found = True
            for concept, rows in _reduce_facts(payload).items():
                reduced.setdefault(concept, []).extend(rows)
        if not found:
            return None
        self._cache_put(key, valid_for, reduced, retrieved_at)
        return reduced

    def _registrations(
        self, cik: int, url: str, deadline: float
    ) -> Iterator[tuple[int, dict[str, Any]]]:
        """The company's SEC record, then that of its former registration, if any."""
        for registration in (cik, FORMER_CIKS.get(cik)):
            if registration is None:
                continue
            try:
                payload = self._http.get_json(
                    url.format(cik=registration), deadline=deadline
                )
            except ProviderHttpError as err:
                if err.kind == "not_found":
                    continue
                raise
            if not isinstance(payload, dict):
                raise ProviderHttpError("malformed")
            yield registration, payload

    # ----------------------------------------------------------------- filings

    def _filing_items(
        self,
        rows: list[Row],
        cik: int,
        cutoff_utc: datetime,
        cutoff_date: date,
        retrieved_at: datetime,
        lookback_days: int,
    ) -> list[NewsItem]:
        earliest = cutoff_date - timedelta(days=lookback_days)
        out: list[NewsItem] = []
        for row in rows:
            if row.get("form") not in FILING_FORMS:
                continue
            accepted = _accepted(row)
            filed = _filed(row)
            if accepted is None or filed is None or accepted > cutoff_utc:
                continue
            if not earliest <= filed <= cutoff_date:
                continue
            codes = [c.strip() for c in row.get("items", "").split(",") if c.strip()]
            form = row["form"]
            title = f"Form {form}"
            if codes:
                title += f" (Items {', '.join(codes)})"
            out.append(
                _item(
                    row,
                    cik,
                    title,
                    "filing",
                    accepted,
                    retrieved_at,
                    EvidenceDetails(
                        providers=[self.name], form_type=form, item_codes=codes
                    ),
                )
            )
        return out

    # ---------------------------------------------------------------- insiders

    def _insider_items(
        self,
        rows: list[Row],
        cik: int,
        cutoff_utc: datetime,
        retrieved_at: datetime,
        deadline: float,
    ) -> list[NewsItem]:
        earliest = cutoff_utc - timedelta(days=INSIDER_LOOKBACK_DAYS)
        selected: list[tuple[Row, datetime]] = []
        for row in rows:
            if row.get("form") not in INSIDER_FORMS:
                continue
            accepted = _accepted(row)
            if accepted is None or not earliest < accepted <= cutoff_utc:
                continue
            selected.append((row, accepted))
        selected.sort(key=lambda p: (p[1], p[0]["accessionNumber"]), reverse=True)

        # The SEC also lists the forms a company files as a shareholder of others.
        own = {cik, FORMER_CIKS.get(cik), None}

        def about_another(form: dict[str, Any] | None) -> bool:
            return form is not None and form["issuer"] not in own

        with ThreadPoolExecutor(max_workers=4) as pool:

            def read(part: list[tuple[Row, datetime]]) -> list[dict[str, Any] | None]:
                return list(
                    pool.map(
                        lambda p: self._form4(p[0], cik, retrieved_at, deadline), part
                    )
                )

            forms = read(selected[:FORM4_FETCH_LIMIT])
            # shortcut: older forms are read only when a recent one is about another
            # company; read them all if a company is found whose recent ten are its own.
            if any(map(about_another, forms)):
                forms += read(selected[FORM4_FETCH_LIMIT:])

        out: list[NewsItem] = []
        for index, (row, accepted) in enumerate(selected):
            form = forms[index] if index < len(forms) else None
            if about_another(form):
                continue
            fields: dict[str, Any] | None = None
            if form is not None and form["state"] == "parsed":
                state, fields = "parsed", form
            elif form is not None or index < FORM4_FETCH_LIMIT:
                state = "unparsed"
            else:
                state = "not_fetched"
            owner = fields.get("owner") if fields else None
            code = fields.get("code") if fields else None
            direction = fields.get("direction") if fields else None
            title = f"Form 4: {owner} ({code})" if owner and code else "Form 4"
            out.append(
                _item(
                    row,
                    cik,
                    title,
                    "insider_transaction",
                    accepted,
                    retrieved_at,
                    EvidenceDetails(
                        providers=[self.name],
                        form_type=row["form"],
                        transaction_code=code,
                        direction=direction,
                        parse_state=state,  # type: ignore[arg-type]
                    ),
                )
            )
        return out

    def _form4(
        self, row: Row, cik: int, retrieved_at: datetime, deadline: float
    ) -> dict[str, Any] | None:
        """Parse fields for one Form 4, or None when the document was not fetched."""
        accession = row["accessionNumber"]
        filed = _filed(row)
        if filed is None:
            return None
        key = f"form4:{accession}"
        cached = self._cache_get(key, filed)
        # Entries from before 2026-12-27 do not say whose shares the form is about.
        if isinstance(cached, dict) and "issuer" in cached:
            return cached
        url = form4_url(cik, row)
        if url is None:
            return None
        try:
            text = self._http.get_text(url, deadline=deadline)
        except ProviderHttpError:
            return None
        result = _parse_form4(text)
        if result.get("state") == "parsed":
            # An unparsed result is never cached: a transient notice page or odd
            # body must not pin the filing as unparsed forever.
            self._cache_put(key, filed, result, retrieved_at, immutable=True)
        return result


# ---------------------------------------------------------------------- helpers


def _text(value: object) -> str | None:
    if isinstance(value, (str, int)) and not isinstance(value, bool):
        text = str(value).strip()
        return text or None
    return None


def _accepted(row: Row) -> datetime | None:
    try:
        parsed = datetime.fromisoformat(
            row["acceptanceDateTime"].replace("Z", "+00:00")
        )
    except (KeyError, ValueError):
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    return parsed.astimezone(UTC)


def _filed(row: Row) -> date | None:
    try:
        return date.fromisoformat(row["filingDate"])
    except (KeyError, ValueError):
        return None


def reduce_rows(payload: dict[str, Any], cutoff_date: date) -> list[Row]:
    filings = payload.get("filings")
    recent = filings.get("recent") if isinstance(filings, dict) else None
    if not isinstance(recent, dict):
        return []
    columns = {k: recent.get(k) for k in _ROW_KEYS}
    if not all(isinstance(v, list) for v in columns.values()):
        return []
    oldest = cutoff_date - timedelta(days=SUBMISSIONS_KEEP_DAYS)
    wanted = {*FILING_FORMS, *INSIDER_FORMS}
    rows: list[Row] = []
    for values in zip(*(columns[k] for k in _ROW_KEYS), strict=False):
        row = {
            k: v if isinstance(v, str) else ""
            for k, v in zip(_ROW_KEYS, values, strict=True)
        }
        filed = _filed(row)
        if row["form"] in wanted and filed is not None and filed >= oldest:
            if row["accessionNumber"]:
                rows.append(row)
    return rows


def _fact_date(value: object) -> date | None:
    if not isinstance(value, str):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


@dataclass(frozen=True, slots=True)
class Fact:
    """One figure from a filing. A balance, such as total assets, has no start."""

    start: date | None
    end: date
    filed: date
    form: str
    fiscal_period: str
    val: float


# Concept -> period end -> the latest filed fact.
Stated = dict[str, dict[date, Fact]]


def read_fact(raw: object) -> Fact | None:
    """None when the fact is malformed."""
    if not isinstance(raw, dict):
        return None
    form, val, period = raw.get("form"), raw.get("val"), raw.get("fp")
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        return None
    if not isinstance(form, str) or not isinstance(period, str):
        return None
    start, end, filed = (_fact_date(raw.get(k)) for k in ("start", "end", "filed"))
    if end is None or filed is None or (start is None and "start" in raw):
        return None
    return Fact(start, end, filed, form, period, float(val))


def lasts(fact: Fact, shortest: int, longest: int) -> bool:
    return (
        fact.start is not None and shortest <= (fact.end - fact.start).days <= longest
    )


def is_annual(fact: Fact) -> bool:
    return (
        fact.form in ANNUAL_FORMS
        and fact.fiscal_period == "FY"
        and lasts(fact, ANNUAL_MIN_DAYS, ANNUAL_MAX_DAYS)
    )


def latest_by_end(facts: Iterable[Fact]) -> dict[date, Fact]:
    out: dict[date, Fact] = {}
    for fact in facts:
        current = out.get(fact.end)
        if current is None or fact.filed > current.filed:
            out[fact.end] = fact
    return out


def _annual(raw: object) -> Fact | None:
    """One annual 10-K fact, or None when it is not annual or is malformed."""
    fact = read_fact(raw)
    return fact if fact is not None and is_annual(fact) else None


def _reduce_facts(payload: dict[str, Any]) -> dict[str, list[dict[str, Any]]]:
    """Keep only the annual USD facts of the concepts in use, with selection fields."""
    facts = payload.get("facts")
    gaap = facts.get("us-gaap") if isinstance(facts, dict) else None
    if not isinstance(gaap, dict):
        return {}
    reduced: dict[str, list[dict[str, Any]]] = {}
    for concept in (
        *REVENUE_CONCEPTS,
        *BANK_REVENUE_CONCEPTS,
        RENT_CONCEPT,
        NET_INCOME_CONCEPT,
        TOTAL_PROFIT_CONCEPT,
        *OUTSIDE_SHARE_CONCEPTS,
        COMMON_PROFIT_CONCEPT,
    ):
        node = gaap.get(concept)
        units = node.get("units") if isinstance(node, dict) else None
        rows = units.get("USD") if isinstance(units, dict) else None
        if not isinstance(rows, list):
            continue
        kept = [
            {k: row[k] for k in _FACT_KEYS} for row in rows if _annual(row) is not None
        ]
        if kept:
            reduced[concept] = kept
    return reduced


def _latest_by_end(rows: object, filed_by: date | None = None) -> dict[date, Fact]:
    """Annual facts keyed by period end, keeping the latest filed of each end.

    Facts filed after `filed_by` are ignored, so a run never sees a later filing.
    """
    if not isinstance(rows, list):
        return {}
    return latest_by_end(
        fact
        for raw in rows
        if (fact := _annual(raw)) is not None
        and (filed_by is None or fact.filed <= filed_by)
    )


def _select_fundamentals(
    facts: dict[str, list[dict[str, Any]]], filed_by: date | None = None
) -> dict[str, Any] | None:
    stated = {c: _latest_by_end(rows, filed_by) for c, rows in facts.items()}
    best = select_revenue(stated)
    if best is None:
        return None
    concept, by_end = best
    end = max(by_end)
    if not is_whole_revenue(stated, concept, by_end[end]):
        return None
    current = by_end[end]
    prior_ends = [
        e for e in by_end if ANNUAL_MIN_DAYS <= (end - e).days <= ANNUAL_MAX_DAYS
    ]
    prior = by_end[max(prior_ends)] if prior_ends else None
    return {
        "fiscal_year": end.year,
        "period_end": end,
        "form": current.form,
        "revenue": current.val,
        "prior_revenue": prior.val if prior is not None else None,
        "net_income": own_net_income(stated, end, current.val),
        "revenue_concept": concept,
    }


def select_revenue(stated: Stated) -> tuple[str, dict[date, Fact]] | None:
    """The revenue concept that reaches the newest period, with its values by end."""
    net_interest, other_income = (stated.get(c, {}) for c in BANK_REVENUE_CONCEPTS)
    # The first of equals wins, so a bank's full revenue comes before a stated part.
    candidates = {
        "+".join(BANK_REVENUE_CONCEPTS): {
            end: replace(part, val=part.val + other.val)
            for end, part in net_interest.items()
            if (other := other_income.get(end)) is not None
        },
        **{c: stated.get(c, {}) for c in REVENUE_CONCEPTS},
    }
    reported = [(concept, by_end) for concept, by_end in candidates.items() if by_end]
    return max(reported, key=lambda c: max(c[1]), default=None)


def is_whole_revenue(stated: Stated, concept: str, revenue: Fact) -> bool:
    """False when a part that belongs in the revenue is larger than the revenue."""
    parts = []
    if concept in REVENUE_CONCEPTS:
        parts.append(BANK_REVENUE_CONCEPTS[0])
    if concept.startswith("RevenueFromContract"):
        parts.append(RENT_CONCEPT)
    return not any(
        (part := stated.get(c, {}).get(revenue.end)) and part.val > revenue.val
        for c in parts
    )


def own_net_income(stated: Stated, end: date, revenue: float | None) -> float | None:
    """The period's profit for the company's own shareholders, or None when unsure.

    Without the company's own figure it is the total profit less the outside share. On
    648 large companies this matched the stated figure in 97% of the years that have both.
    """

    def value(concept: str) -> float | None:
        fact = stated.get(concept, {}).get(end)
        return fact.val if fact is not None else None

    own = value(NET_INCOME_CONCEPT)
    if own is not None:
        return own
    total, common = value(TOTAL_PROFIT_CONCEPT), value(COMMON_PROFIT_CONCEPT)
    # A profit above the revenue means the revenue concept covers only part of it.
    if total is None or (revenue is not None and total > revenue):
        return None
    outside = value(OUTSIDE_SHARE_CONCEPTS[0])
    if outside is None:
        had_outside_share = any(
            end - OUTSIDE_SHARE_MEMORY <= earlier <= end
            for concept in OUTSIDE_SHARE_CONCEPTS
            for earlier in stated.get(concept, {})
        )
        if had_outside_share and (common is None or not _same(total, common)):
            return None
        outside = 0.0
    own = total - outside
    # Common shareholders get what is left after preferred dividends, so never more.
    if common is not None and own < common and not _same(own, common):
        return None
    return own


def _same(a: float, b: float) -> bool:
    """Equal but for rounding in the filing."""
    return math.isclose(a, b, rel_tol=0.005)


def index_url(cik: int, accession: str) -> str:
    return ARCHIVE_URL.format(
        cik=cik, folder=accession.replace("-", ""), name=f"{accession}-index.htm"
    )


def form4_url(cik: int, row: Row) -> str | None:
    """The raw XML behind the styled page that the filing list names."""
    document = _XSL_PREFIX.sub("", row.get("primaryDocument", ""))
    if not document:
        return None
    folder = row["accessionNumber"].replace("-", "")
    return ARCHIVE_URL.format(cik=cik, folder=folder, name=document)


def _item(
    row: Row,
    cik: int,
    title: str,
    source_type: Any,
    accepted: datetime,
    retrieved_at: datetime,
    details: EvidenceDetails,
) -> NewsItem:
    accession = row["accessionNumber"]
    return NewsItem(
        evidence_id=f"sec-{accession}",
        provider="edgar",
        publisher="SEC EDGAR",
        title=title,
        url=index_url(cik, accession),
        event_time=accepted,
        retrieved_at=retrieved_at,
        source_type=source_type,
        details=details,
    )


def _parse_form4(text: str) -> dict[str, Any]:
    """Reduce a Form 4 document to issuer, owner, transaction code and direction."""
    try:
        root = ElementTree.fromstring(text)
    except (ElementTree.ParseError, DefusedXmlException, ValueError):
        return {"state": "unparsed", "issuer": None}
    issuer = find_text(root, "issuer/issuerCik") or ""
    about = {"issuer": int(issuer) if issuer.isdecimal() else None}
    transaction = root.find("nonDerivativeTable/nonDerivativeTransaction")
    if transaction is None:
        transaction = root.find("derivativeTable/derivativeTransaction")
    if transaction is None:
        return {"state": "unparsed", **about}
    code = find_text(transaction, "transactionCoding/transactionCode")
    flag = find_text(
        transaction, "transactionAmounts/transactionAcquiredDisposedCode/value"
    )
    owner = find_text(root, "reportingOwner/reportingOwnerId/rptOwnerName")
    if owner is not None:
        owner = " ".join(owner.split())[:_OWNER_MAX] or None
    direction = {"A": "acquired", "D": "disposed"}.get(flag or "")
    if code is None and owner is None:
        return {"state": "unparsed", **about}
    return {
        "state": "parsed",
        **about,
        "owner": owner,
        "code": code,
        "direction": direction,
    }


def find_text(node: Any, path: str) -> str | None:
    found = node.find(path)
    if found is None or found.text is None:
        return None
    text = found.text.strip()
    return text or None
