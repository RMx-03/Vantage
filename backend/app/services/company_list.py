"""The stored list of US-listed companies: basic SEC details, no prices.

One row of the provider cache holds the whole list, exempt from the cache's purge.
scripts/refresh_company_list.py replaces it.
"""

from datetime import date, datetime
from typing import Any

from app.providers.cache import ProviderCache

_PROVIDER = "edgar"
_KEY = "company_list"
# The cache keys every entry by day. The list has only a current version, so its day is fixed.
_DAY = date(2000, 1, 1)


def read_company_list(cache: ProviderCache) -> dict[str, Any] | None:
    """The day the list was refreshed and its rows, or None before the first refresh.

    A row is ticker, name, exchange, industry, headquarters, other share classes.
    """
    entry = cache.get(_PROVIDER, _KEY, _DAY)
    if entry is None:
        return None
    return {
        "updated": entry.retrieved_at.date().isoformat(),
        "companies": entry.payload,
    }


def store_company_list(cache: ProviderCache, rows: list[Any], now: datetime) -> None:
    cache.put(_PROVIDER, _KEY, _DAY, rows, now, immutable=True)
