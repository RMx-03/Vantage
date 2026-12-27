from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import delete, func, insert, select

from app.db.models import WatchlistSymbolRow
from app.db.session import SessionFactory
from app.domain.watchlist import MAX_SYMBOLS

_LOCK = 20261227


class WatchlistRepository:
    def list_owned(self, user_id: UUID) -> list[str]:
        with SessionFactory() as session:
            return list(
                session.scalars(
                    select(WatchlistSymbolRow.symbol)
                    .where(WatchlistSymbolRow.user_id == user_id)
                    .order_by(WatchlistSymbolRow.symbol)
                )
            )

    def add_owned(self, user_id: UUID, symbol: str) -> bool:
        """Add a symbol, or keep it if it is there; False when the list is full."""
        with SessionFactory() as session, session.begin():
            # One add at a time per user, or two could both see the last free place.
            session.execute(
                select(func.pg_advisory_xact_lock(_LOCK, func.hashtext(str(user_id))))
            )
            symbols = session.scalars(
                select(WatchlistSymbolRow.symbol).where(
                    WatchlistSymbolRow.user_id == user_id
                )
            ).all()
            if symbol in symbols:
                return True
            if len(symbols) >= MAX_SYMBOLS:
                return False
            session.execute(
                insert(WatchlistSymbolRow).values(
                    user_id=user_id, symbol=symbol, created_at=datetime.now(UTC)
                )
            )
            return True

    def remove_owned(self, user_id: UUID, symbol: str) -> None:
        with SessionFactory() as session, session.begin():
            session.execute(
                delete(WatchlistSymbolRow).where(
                    WatchlistSymbolRow.user_id == user_id,
                    WatchlistSymbolRow.symbol == symbol,
                )
            )
