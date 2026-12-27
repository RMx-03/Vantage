import gzip
import json
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Response

from app.api.deps import get_current_user, require_verified_user
from app.domain.company import (
    CompanyFilings,
    CompanyFinancials,
    CompanyInsiders,
    CompanyPrices,
)
from app.domain.errors import VantageError
from app.domain.research import Symbol
from app.providers.cache import ProviderCache
from app.providers.contracts import CompanyDataProvider, HistoryProvider
from app.repositories.provider_cache import PostgresProviderCache
from app.services.company_list import read_company_list
from app.services.company_page import (
    get_company_data,
    get_price_history,
    read_prices,
)

router = APIRouter(tags=["companies"], dependencies=[Depends(get_current_user)])

# One company's page. Each view uses shared provider quotas, hence the verified email.
_verified = [Depends(require_verified_user)]
Source = Annotated[CompanyDataProvider, Depends(get_company_data)]


def get_company_cache() -> ProviderCache:
    return PostgresProviderCache()


@router.get("")
def list_companies(
    cache: Annotated[ProviderCache, Depends(get_company_cache)],
    accept_encoding: Annotated[str, Header()] = "",
) -> Response:
    """US-listed companies with basic SEC details, the same for every signed-in user."""
    companies = read_company_list(cache)
    if companies is None:
        raise VantageError(
            code="NOT_FOUND", safe_message="The company list has not been loaded yet."
        )
    body = json.dumps(companies, ensure_ascii=False, separators=(",", ":")).encode()
    headers = {"Cache-Control": "private, max-age=3600", "Vary": "Accept-Encoding"}
    # About 520 KB, and a quarter of that compressed.
    if "gzip" in accept_encoding:
        body = gzip.compress(body, compresslevel=6)
        headers["Content-Encoding"] = "gzip"
    return Response(body, media_type="application/json", headers=headers)


@router.get("/{symbol}/prices", dependencies=_verified)
def company_prices(
    symbol: Symbol, history: Annotated[HistoryProvider, Depends(get_price_history)]
) -> CompanyPrices:
    return read_prices(history, symbol)


@router.get("/{symbol}/financials", dependencies=_verified)
def company_financials(symbol: Symbol, source: Source) -> CompanyFinancials:
    return source.fetch_financials(symbol, datetime.now(UTC))


@router.get("/{symbol}/filings", dependencies=_verified)
def company_filings(symbol: Symbol, source: Source) -> CompanyFilings:
    return source.fetch_filings(symbol, datetime.now(UTC))


@router.get("/{symbol}/insiders", dependencies=_verified)
def company_insiders(symbol: Symbol, source: Source) -> CompanyInsiders:
    return source.fetch_insiders(symbol, datetime.now(UTC))
