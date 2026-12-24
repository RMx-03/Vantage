from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text

from app.db.session import SessionFactory
from app.repositories.provider_cache import PostgresProviderCache
from app.services.company_list import read_company_list, store_company_list

pytestmark = pytest.mark.integration


def test_the_stored_list_survives_the_cache_purge_and_is_replaced_in_place() -> None:
    cache = PostgresProviderCache(purge_interval_seconds=0)
    now = datetime.now(UTC)
    row = ["AAPL", "Apple Inc.", "Nasdaq", None, "CA", ["X.A"]]
    try:
        store_company_list(cache, [["OLD", "Old", "NYSE", None, None, []]], now)
        store_company_list(cache, [row], now - timedelta(days=90))
        cache.put("test-purge", "k", now.date(), {}, now)  # purges what is due
        assert read_company_list(cache) == {
            "updated": (now - timedelta(days=90)).date().isoformat(),
            "companies": [row],
        }
    finally:
        with SessionFactory() as session, session.begin():
            session.execute(
                text(
                    "DELETE FROM vantage_app.provider_cache "
                    "WHERE provider = 'test-purge' OR cache_key = 'company_list'"
                )
            )
