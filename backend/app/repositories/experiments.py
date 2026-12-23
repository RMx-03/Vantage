"""Owner-scoped persistence for Research Workbench experiments."""

from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import Text, case, cast, delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased, defer

from app.db.models import ExperimentRow
from app.db.session import SessionFactory
from app.domain.experiments import (
    ExperimentRecord,
    ExperimentResult,
    ExperimentSpec,
    ExperimentSummary,
)
from app.domain.research import ResearchStatus, WorkflowStatus

_RUNNING = WorkflowStatus.RUNNING.value
_ONE_RUNNING = "ux_experiments_one_running_per_owner"
_REPLAY_OF = "experiments_replay_of_fkey"


class ExperimentInFlight(Exception):
    """The owner already has a running experiment (enforced by a unique index)."""


class ReplayOriginalDeleted(Exception):
    """The replayed experiment was deleted before its replay was saved."""


# Advisory-lock namespace for one owner's shared frozen inputs.
_INPUTS_LOCK = 0x56_45_58_50


def _lock_owner_inputs(session: Session, owner: Any) -> None:
    """Serialize everything that drops or hands on an owner's shared inputs.

    Taken as the transaction's first statement. Under READ COMMITTED (the
    session default) each later statement takes a fresh snapshot, so it sees
    whatever the previous holder of the lock committed; under REPEATABLE READ
    this would silently stop working. Row locks alone cannot do this: a plain
    read neither waits for them nor sees uncommitted hand-offs.
    """
    session.execute(
        select(
            func.pg_advisory_xact_lock(_INPUTS_LOCK, func.hashtext(cast(owner, Text)))
        )
    )


def _record(row: ExperimentRow) -> ExperimentRecord:
    return ExperimentRecord(
        id=row.public_id,
        status=WorkflowStatus(row.status),
        research_status=ResearchStatus(row.research_status)
        if row.research_status
        else None,
        error_code=row.error_code,
        error_message=row.error_message_safe,
        created_at=row.created_at,
        started_at=row.started_at,
        completed_at=row.completed_at,
        spec=ExperimentSpec.model_validate(row.spec),
        spec_hash=row.spec_hash,
        inputs_hash=row.inputs_hash,
        inputs_bytes=row.inputs_bytes,
        result=ExperimentResult.model_validate(row.result) if row.result else None,
        versions=row.versions,
        replay_of=row.replay_of,
    )


class ExperimentRepository:
    def create_running(
        self,
        user_id: UUID,
        spec: ExperimentSpec,
        versions: dict[str, str],
        replay_of: UUID | None = None,
    ) -> ExperimentRecord:
        now = datetime.now(UTC)
        try:
            return self._insert_running(user_id, spec, versions, replay_of, now)
        except IntegrityError as exc:
            constraint = getattr(getattr(exc.orig, "diag", None), "constraint_name", "")
            if constraint == _ONE_RUNNING:
                raise ExperimentInFlight from None
            if constraint == _REPLAY_OF:
                raise ReplayOriginalDeleted from None
            raise

    def _insert_running(
        self,
        user_id: UUID,
        spec: ExperimentSpec,
        versions: dict[str, str],
        replay_of: UUID | None,
        now: datetime,
    ) -> ExperimentRecord:
        with SessionFactory() as session, session.begin():
            row = ExperimentRow(
                public_id=uuid4(),
                user_id=user_id,
                status=_RUNNING,
                created_at=now,
                started_at=now,
                spec=spec.model_dump(mode="json"),
                spec_hash=spec.spec_hash(),
                inputs_bytes=0,
                versions=versions,
                replay_of=replay_of,
            )
            session.add(row)
            session.flush()
            return _record(row)

    def save_success(
        self,
        public_id: UUID,
        inputs: bytes,
        inputs_hash: str,
        result: ExperimentResult,
        versions: dict[str, str],
        *,
        store_inputs: bool = True,
    ) -> bool:
        """Store inputs and result, only while the experiment is still running.

        A replay passes ``store_inputs=False``: it keeps no copy while another
        of the owner's rows holds the same inputs, found again by ``inputs_hash``.
        """
        other = aliased(ExperimentRow)
        held = (
            select(other.id)
            .where(
                other.user_id == ExperimentRow.user_id,
                other.inputs_hash == inputs_hash,
                other.inputs.is_not(None),
            )
            .exists()
        )
        values: dict[str, Any] = {
            "status": WorkflowStatus.SUCCEEDED.value,
            "research_status": result.research_status.value,
            "completed_at": datetime.now(UTC),
            # The original may have been deleted while this replay ran.
            "inputs": inputs if store_inputs else case((held, None), else_=inputs),
            "inputs_hash": inputs_hash,
            "inputs_bytes": len(inputs),
            "result": result.model_dump(mode="json"),
            "versions": versions,
        }
        return self._finish(public_id, values, lock_inputs=not store_inputs)

    def fail_if_running(
        self, public_id: UUID, error_code: str, error_message: str, now: datetime
    ) -> bool:
        values = {
            "status": WorkflowStatus.FAILED.value,
            "research_status": ResearchStatus.FAILED.value,
            "completed_at": now,
            "error_code": error_code,
            "error_message_safe": error_message,
        }
        return self._finish(public_id, values)

    def _finish(
        self, public_id: UUID, values: dict[str, Any], *, lock_inputs: bool = False
    ) -> bool:
        with SessionFactory() as session, session.begin():
            if lock_inputs:
                owner = select(ExperimentRow.user_id).where(
                    ExperimentRow.public_id == public_id
                )
                _lock_owner_inputs(session, owner.scalar_subquery())
            result = session.execute(
                update(ExperimentRow)
                .where(
                    ExperimentRow.public_id == public_id,
                    ExperimentRow.status == _RUNNING,
                )
                .values(**values)
            )
            return bool(result.rowcount)  # type: ignore[attr-defined]

    def get_owned(self, user_id: UUID, public_id: UUID) -> ExperimentRecord | None:
        with SessionFactory() as session:
            row = session.scalars(
                select(ExperimentRow)
                .options(defer(ExperimentRow.inputs))  # ~3 MB; only replay reads it
                .where(
                    ExperimentRow.public_id == public_id,
                    ExperimentRow.user_id == user_id,
                )
            ).first()
            return _record(row) if row else None

    def get_inputs_owned(self, user_id: UUID, public_id: UUID) -> bytes | None:
        """The experiment's frozen inputs, wherever the owner's rows hold them."""
        digest = (
            select(ExperimentRow.inputs_hash)
            .where(
                ExperimentRow.public_id == public_id,
                ExperimentRow.user_id == user_id,
            )
            .scalar_subquery()
        )
        with SessionFactory() as session:
            return session.scalar(
                select(ExperimentRow.inputs)
                .where(
                    ExperimentRow.user_id == user_id,
                    ExperimentRow.inputs_hash == digest,
                    ExperimentRow.inputs.is_not(None),
                )
                # Same prices either way; the row's own copy keeps its provenance.
                .order_by((ExperimentRow.public_id == public_id).desc())
                .limit(1)
            )

    def list_owned(self, user_id: UUID, limit: int = 20) -> list[ExperimentSummary]:
        capped = min(max(1, limit), 50)
        with SessionFactory() as session:
            rows = session.execute(
                select(
                    ExperimentRow.public_id,
                    ExperimentRow.status,
                    ExperimentRow.research_status,
                    ExperimentRow.created_at,
                    ExperimentRow.spec,
                    ExperimentRow.replay_of,
                )
                .where(ExperimentRow.user_id == user_id)
                .order_by(ExperimentRow.created_at.desc(), ExperimentRow.id.desc())
                .limit(capped)
            ).all()
        summaries = []
        for public_id, status, research_status, created_at, spec, replay_of in rows:
            parsed = ExperimentSpec.model_validate(spec)
            summaries.append(
                ExperimentSummary(
                    id=public_id,
                    status=WorkflowStatus(status),
                    research_status=ResearchStatus(research_status)
                    if research_status
                    else None,
                    created_at=created_at,
                    question=parsed.question,
                    template=parsed.strategy.template,
                    symbols=list(parsed.symbols),
                    start=parsed.start,
                    end=parsed.end,
                    replay_of=replay_of,
                )
            )
        return summaries

    def delete_owned(self, user_id: UUID, public_id: UUID) -> bool:
        """Delete one experiment; a replay sharing its inputs inherits them."""
        with SessionFactory() as session, session.begin():
            _lock_owner_inputs(session, user_id)
            owned = (
                ExperimentRow.public_id == public_id,
                ExperimentRow.user_id == user_id,
            )
            digest = session.scalar(
                select(ExperimentRow.inputs_hash)
                .where(*owned, ExperimentRow.inputs.is_not(None))
                .with_for_update()
            )
            # Only the last row holding this blob hands it on.
            if digest is not None and not session.scalar(
                select(func.count()).where(
                    ExperimentRow.user_id == user_id,
                    ExperimentRow.inputs_hash == digest,
                    ExperimentRow.inputs.is_not(None),
                    ExperimentRow.public_id != public_id,
                )
            ):
                heir = session.scalar(
                    select(ExperimentRow.id)
                    .where(
                        ExperimentRow.user_id == user_id,
                        ExperimentRow.inputs_hash == digest,
                        ExperimentRow.inputs.is_(None),
                    )
                    .order_by(ExperimentRow.id)
                    .limit(1)
                    .with_for_update()
                )
                if heir is not None:
                    blob = select(ExperimentRow.inputs).where(*owned)
                    session.execute(
                        update(ExperimentRow)
                        .where(ExperimentRow.id == heir)
                        .values(inputs=blob.scalar_subquery())
                    )
            result = session.execute(delete(ExperimentRow).where(*owned))
            return bool(result.rowcount)  # type: ignore[attr-defined]

    def count_owned(self, user_id: UUID) -> int:
        return self._count(ExperimentRow.user_id == user_id)

    def running_count_owned(self, user_id: UUID) -> int:
        return self._count(
            ExperimentRow.user_id == user_id, ExperimentRow.status == _RUNNING
        )

    def _count(self, *conditions: Any) -> int:
        with SessionFactory() as session:
            return int(session.scalar(select(func.count()).where(*conditions)) or 0)

    def total_stored_bytes(self) -> int:
        """Frozen inputs plus stored results, counting each stored blob once."""
        stored = func.coalesce(
            func.octet_length(ExperimentRow.inputs), 0
        ) + func.coalesce(func.pg_column_size(ExperimentRow.result), 0)
        with SessionFactory() as session:
            return int(session.scalar(select(func.coalesce(func.sum(stored), 0))) or 0)

    def list_stale_running(self, *, started_before: datetime) -> list[UUID]:
        with SessionFactory() as session:
            return list(
                session.scalars(
                    select(ExperimentRow.public_id)
                    .where(
                        ExperimentRow.status == _RUNNING,
                        ExperimentRow.started_at < started_before,
                    )
                    .order_by(ExperimentRow.id)
                ).all()
            )
