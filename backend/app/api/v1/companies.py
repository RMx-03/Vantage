import gzip
import json
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Response

from app.api.deps import get_current_user
from app.domain.errors import VantageError
from app.providers.cache import ProviderCache
from app.repositories.provider_cache import PostgresProviderCache
from app.services.company_list import read_company_list

router = APIRouter(tags=["companies"], dependencies=[Depends(get_current_user)])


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
