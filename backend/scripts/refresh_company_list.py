"""Refresh the list of US-listed companies shown on the research home page.

Reads the SEC's exchange list, then each company's SEC record for its industry and
headquarters, and replaces the stored list. Nothing else updates it. Run it from the
backend root, by hand or as a Heroku Scheduler job:

    python -m scripts.refresh_company_list

It takes 15 to 20 minutes, at no more than 8 requests a second (the SEC allows 10). If it
fails, the stored list stays as it was. SEC_USER_AGENT must hold a contact, which goes to
the SEC and is never printed.
"""

import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from app.core.config import settings
from app.providers.cache import ProviderCache
from app.providers.edgar import SUBMISSIONS_URL
from app.providers.http import ProviderHttp, ProviderHttpError, RateLimiter
from app.repositories.provider_cache import PostgresProviderCache
from app.services.company_list import read_company_list, store_company_list

LIST_URL = "https://www.sec.gov/files/company_tickers_exchange.json"

FIELDS = ["cik", "name", "ticker", "exchange"]
EXCHANGES = {"Nasdaq", "NYSE", "CBOE", "TXSE"}
TICKER = re.compile(r"[A-Z][A-Z0-9]{0,9}(-[A-Z]{1,4})?")
# A company's own shares: a plain ticker or one share class ("BRK-B"). Every other suffix is
# a preferred share (-P, -PA), unit (-UN), warrant (-WT) or right (-RI).
OWN_SHARES = re.compile(r"[A-Z0-9]+(-[A-OQ-Z])?")
# Nasdaq marks the same things with a fifth letter: always W, U or R for warrants, units and
# rights, and one of these for preferred shares when the plain ticker is listed too.
NASDAQ_NOT_SHARES = re.compile(r"[A-Z]{4}[WUR]")
NASDAQ_PREFERRED = "PONM"
MIN_SHARE_OF_PREVIOUS = 0.8
MAX_SHARE_UNREAD = 0.01

Details = tuple[str | None, str | None]


class ListError(Exception):
    """The SEC data cannot be used, so the stored list stays as it is."""


@dataclass
class Company:
    cik: int
    ticker: str
    name: str
    exchange: str
    others: list[str] = field(default_factory=list)


def listed_companies(payload: Any) -> list[Company]:
    """One entry per company, in the SEC's order, under its first listed ticker."""
    if not isinstance(payload, dict) or payload.get("fields") != FIELDS:
        raise ListError("the SEC list has an unexpected shape")
    listed: list[tuple[int, str, str, str]] = []
    for row in payload.get("data") or []:
        if not isinstance(row, list) or len(row) != len(FIELDS):
            raise ListError("the SEC list has a malformed row")
        cik, name, ticker, exchange = row
        if exchange not in EXCHANGES:
            continue
        if not isinstance(cik, int) or not name or not TICKER.fullmatch(str(ticker)):
            raise ListError("the SEC list has a malformed row")
        listed.append((cik, str(name).strip(), ticker, exchange))

    tickers = {(cik, ticker) for cik, _, ticker, _ in listed}
    companies: dict[int, Company] = {}
    for cik, name, ticker, exchange in listed:
        if not OWN_SHARES.fullmatch(ticker):
            continue
        if exchange == "Nasdaq" and (
            NASDAQ_NOT_SHARES.fullmatch(ticker)
            or (ticker[-1] in NASDAQ_PREFERRED and (cik, ticker[:-1]) in tickers)
        ):
            continue
        # As the research search box and the price provider write it.
        symbol = ticker.replace("-", ".")
        if cik in companies:
            companies[cik].others.append(symbol)
        else:
            companies[cik] = Company(cik, symbol, name, exchange)
    if not companies:
        raise ListError("the SEC list has no listed company")
    return list(companies.values())


def details(payload: Any) -> Details:
    """Industry, and the state (US) or country of the business address."""
    if not isinstance(payload, dict):
        raise ListError("an SEC company record is malformed")
    business = (payload.get("addresses") or {}).get("business") or {}
    # Abroad the code is the SEC's own ("L2"), so its description says more. In the US both
    # hold the state's postal code.
    headquarters = (
        business.get("country")
        or business.get("stateOrCountryDescription")
        or business.get("stateOrCountry")
    )
    return payload.get("sicDescription") or None, headquarters or None


def _refuse_a_loss(what: str, now: int, before: int) -> None:
    if now < before * MIN_SHARE_OF_PREVIOUS:
        raise ListError(f"only {now} {what}, {before} before")


def _all_details(
    http: ProviderHttp, ciks: list[int], workers: int, pause_seconds: float
) -> dict[int, Details]:
    """Details by CIK, without the few that could not be read."""

    def fetch(cik: int) -> Details | None:
        try:
            return details(http.get_json(SUBMISSIONS_URL.format(cik=cik)))
        except ProviderHttpError as err:
            if err.kind == "not_found":
                return None, None
            if err.kind in ("auth", "rate_limited"):
                raise  # the SEC is refusing us, so stop asking
            return None

    found: dict[int, Details] = {}
    # A second round, after a pause, for the records that a brief fault kept back.
    for second_round in (False, True):
        pending = [cik for cik in ciks if cik not in found]
        if second_round and pending:
            time.sleep(pause_seconds)
        with ThreadPoolExecutor(workers) as pool:
            futures = {pool.submit(fetch, cik): cik for cik in pending}
            try:
                for done, future in enumerate(as_completed(futures), 1):
                    result = future.result()
                    if result is not None:
                        found[futures[future]] = result
                    if done % 500 == 0:
                        print(f"{done} of {len(pending)}", flush=True)
            except BaseException:
                pool.shutdown(cancel_futures=True)
                raise
    unread = len(ciks) - len(found)
    if unread > len(ciks) * MAX_SHARE_UNREAD:
        raise ListError(f"{unread} company records could not be read")
    if unread:
        print(f"{unread} company records could not be read; kept as they were")
    return found


def refresh(
    http: ProviderHttp,
    cache: ProviderCache,
    now: datetime,
    *,
    workers: int = 4,
    pause_seconds: float = 30,
) -> int:
    companies = listed_companies(http.get_json(LIST_URL))
    stored = read_company_list(cache)
    before = stored["companies"] if stored else []
    _refuse_a_loss("companies", len(companies), len(before))

    found = _all_details(http, [c.cik for c in companies], workers, pause_seconds)
    known_before = {row[0]: (row[3], row[4]) for row in before}
    rows = []
    for c in companies:
        known = found.get(c.cik) or known_before.get(c.ticker, (None, None))
        rows.append([c.ticker, c.name, c.exchange, *known, c.others])
    for column, what in ((3, "industries"), (4, "headquarters")):
        filled = [sum(1 for r in table if r[column]) for table in (rows, before)]
        _refuse_a_loss(what, *filled)
    store_company_list(cache, rows, now)
    return len(rows)


def main() -> None:
    if not settings.SEC_USER_AGENT:
        sys.exit("Set SEC_USER_AGENT first; the SEC requires a contact.")
    http = ProviderHttp(
        timeout_seconds=30,
        limiter=RateLimiter(8, 1.0, max_wait_seconds=30),
        headers={"User-Agent": settings.SEC_USER_AGENT},
    )
    try:
        count = refresh(http, PostgresProviderCache(), datetime.now(UTC))
    except (ListError, ProviderHttpError) as err:
        sys.exit(f"The stored list was not changed: {err}.")
    print(f"{count} companies stored")


if __name__ == "__main__":
    main()
